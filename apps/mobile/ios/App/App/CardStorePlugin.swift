import Capacitor
import StoreKit

final class SeaRealmViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CardStorePlugin())
    }
}

@objc(CardStorePlugin)
public final class CardStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CardStorePlugin"
    public let jsName = "CardStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "price", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recover", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise)
    ]
    private let prefix = "com.searealm.simulator.card."
    private var observer: Task<Void, Never>?
    @MainActor private var pending: [String: StoreKit.Transaction] = [:]
    @MainActor private var buying = false

    public override func load() {
        observer = Task { @MainActor [weak self] in
            for await update in StoreKit.Transaction.updates {
                guard let self else { return }
                if let data = self.delivery(update) {
                    self.notifyListeners("transaction", data: data, retainUntilConsumed: true)
                }
            }
        }
    }

    deinit { observer?.cancel() }

    // Both native verification and server verification must succeed. Keep the
    // transaction unfinished until the account ledger has committed delivery.
    @MainActor private func delivery(_ result: VerificationResult<StoreKit.Transaction>) -> JSObject? {
        guard case .verified(let tx) = result, tx.productType == .nonConsumable,
              tx.productID.hasPrefix(prefix), let owner = tx.appAccountToken else { return nil }
        let id = String(tx.id)
        pending[id] = tx
        return ["id": id, "accountId": owner.uuidString.lowercased(), "productId": tx.productID,
                "signedTransaction": result.jwsRepresentation]
    }

    private func lookup(_ call: CAPPluginCall) async throws -> Product {
        guard let id = call.getString("productId"), id.hasPrefix(prefix),
              let product = try await Product.products(for: [id]).first,
              product.type == .nonConsumable, product.id == id else { throw StoreError.unavailable }
        return product
    }
    private enum StoreError: Error { case unavailable }

    @objc func price(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                let product = try await lookup(call)
                call.resolve(["displayPrice": product.displayPrice, "allowed": AppStore.canMakePayments])
            } catch { call.reject("This card is unavailable in the App Store.") }
        }
    }

    @objc func buy(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !buying, AppStore.canMakePayments,
                  let account = UUID(uuidString: call.getString("accountId") ?? "") else {
                call.reject("Purchases aren’t available right now.")
                return
            }
            buying = true
            defer { buying = false }
            do {
                let product = try await lookup(call)
                let app = try await AppTransaction.shared
                guard case .verified(let installation) = app,
                      (installation.environment == .production && call.getString("environment") == "Production") ||
                      (installation.environment == .sandbox && call.getString("environment") == "Sandbox") else {
                    call.reject("The App Store and SeaRealm are using different environments.")
                    return
                }
                guard product.displayPrice == call.getString("displayPrice") else {
                    call.reject("The price changed. Reopen this card to review it.")
                    return
                }
                if let existing = await StoreKit.Transaction.currentEntitlement(for: product.id) {
                    guard let data = delivery(existing) else { throw StoreError.unavailable }
                    call.resolve(data)
                    return
                }
                switch try await product.purchase(options: [.appAccountToken(account)]) {
                case .success(let result):
                    guard let data = delivery(result) else { throw StoreError.unavailable }
                    call.resolve(data)
                case .pending: call.resolve(["status": "pending"])
                case .userCancelled: call.resolve(["status": "cancelled"])
                @unknown default: throw StoreError.unavailable
                }
            } catch { call.reject("Apple couldn’t confirm this purchase. Try restoring purchases.") }
        }
    }

    @objc func recover(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                let restore = call.getBool("restore") == true
                if restore { try await AppStore.sync() }
                var deliveries: [String: JSObject] = [:]
                for await result in StoreKit.Transaction.unfinished {
                    if let data = delivery(result), let id = data["id"] as? String { deliveries[id] = data }
                }
                if restore {
                    for await result in StoreKit.Transaction.currentEntitlements {
                        if let data = delivery(result), let id = data["id"] as? String { deliveries[id] = data }
                    }
                }
                call.resolve(["transactions": Array(deliveries.values)])
            } catch { call.reject("Apple couldn’t restore purchases. Please try again.") }
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        Task { @MainActor in
            if let id = call.getString("id"), let tx = pending.removeValue(forKey: id) { await tx.finish() }
            call.resolve()
        }
    }
}
