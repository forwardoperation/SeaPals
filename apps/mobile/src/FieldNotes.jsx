import { encyclopediaCreatureBySlug, encyclopediaSlugByCardId } from "@/data/encyclopedia";
import { Icon } from "./Icon.jsx";

export default function FieldNotes({ cardId }) {
  const entry = encyclopediaCreatureBySlug[encyclopediaSlugByCardId[cardId]];
  if (!entry) return null;
  return <section className="field-notes" aria-label="Field notes">
    <div><Icon name="fish" /><i>{entry.scientificName}</i></div>
    <p>{entry.lookFor}</p>
    <details>
      <summary>Habitat and diet</summary>
      <dl>
        <dt>Habitat</dt><dd>{entry.home}</dd>
        <dt>Diet</dt><dd>{entry.diet}</dd>
      </dl>
    </details>
  </section>;
}
