"""Capture actual opaque reef surface depth at the baked cameras, without saves."""
import array
import builtins
import json
import math
import time
import traceback
from pathlib import Path
import unreal

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'artifacts/reef-calibration'
OUT.mkdir(parents=True, exist_ok=True)
report = {'sourceMap': '/Game/CinematicReef/Maps/Moorea_ForeReef', 'sourceAssetsSaved': False, 'status': 'preparing', 'frames': []}

def record():
    (OUT / 'depth-capture.json').write_text(json.dumps(report, indent=2))

def finish(error=None):
    if error:
        report['status'] = 'error'
        report['error'] = error
    else:
        report['status'] = 'complete'
    record()
    if state.get('callback'):
        unreal.unregister_slate_post_tick_callback(state['callback'])
    unreal.EditorPythonScripting.set_keep_python_script_alive(False)
    unreal.SystemLibrary.quit_editor()

state = {'callback': None, 'index': 0, 'passes': 0, 'last': time.time(), 'capture': None, 'target': None}
try:
    unreal.EditorPythonScripting.set_keep_python_script_alive(True)
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level(report['sourceMap'])
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    hidden = []
    for actor in sub.get_all_level_actors():
        label = actor.get_actor_label()
        if (label.startswith('SR_CineFish_') or label.startswith('Moorea_Tripo') or label == 'Moorea_GreyReefShark'
            or isinstance(actor, (unreal.SkeletalMeshActor, unreal.WaterBodyOcean, unreal.WaterZone))
            or actor.get_class().get_name() == 'SeaRealmFishSchool'):
            actor.set_actor_hidden_in_game(True)
            hidden.append(actor)
    report['hiddenActors'] = [actor.get_actor_label() for actor in hidden]
    for prefix in ('moorea', 'deep'):
        bake = json.loads((ROOT / 'public/models/reef' / (prefix + '-bake.json')).read_text())
        for orientation, frame in bake['frames'].items():
            camera = frame['camera']
            w, h = ((576, 1024) if orientation == 'portrait' else (1024, 576))
            report['frames'].append({'key': prefix + '-' + orientation, 'camera': camera, 'width': w, 'height': h,
                'rawPath': str(OUT / (prefix + '-' + orientation + '-depth.f32')),
                'rawFormat': 'Little-endian float32 scene view-depth centimetres, row-major, top-left origin',
                'sourceImageSha256': frame.get('sourceSha256')})
    capture_actor = sub.spawn_actor_from_class(unreal.SceneCapture2D, unreal.Vector())
    capture_actor.set_actor_label('Transient_SeaRealm_SurfaceDepth')
    capture = capture_actor.get_component_by_class(unreal.SceneCaptureComponent2D)
    capture.set_editor_property('capture_source', unreal.SceneCaptureSource.SCS_SCENE_DEPTH)
    capture.set_editor_property('projection_type', unreal.CameraProjectionMode.ORTHOGRAPHIC)
    capture.set_editor_property('auto_calculate_ortho_planes', False)
    capture.set_editor_property('update_ortho_planes', False)
    capture.set_editor_property('override_custom_near_clipping_plane', True)
    capture.set_editor_property('custom_near_clipping_plane', 1.0)
    capture.set_editor_property('capture_every_frame', False)
    capture.set_editor_property('capture_on_movement', False)
    capture.set_editor_property('always_persist_rendering_state', True)
    for actor in hidden:
        capture.hide_actor_components(actor)
    state['capture'] = capture
    unreal.SystemLibrary.execute_console_command(world, 'r.ForceLOD 0')
    unreal.SystemLibrary.execute_console_command(world, 'foliage.ForceLOD 0')

    def setup_frame():
        frame = report['frames'][state['index']]
        c = frame['camera']
        capture_actor.set_actor_location(unreal.Vector(*c['centerCm']), False, False)
        capture_actor.set_actor_rotation(unreal.Rotator(pitch=c['pitch'], yaw=c['yaw'], roll=c['roll']), False)
        capture.set_editor_property('ortho_width', c['orthoWidthCm'])
        target = unreal.RenderingLibrary.create_render_target2d(world, frame['width'], frame['height'], unreal.TextureRenderTargetFormat.RTF_RGBA32F)
        capture.set_editor_property('texture_target', target)
        state['target'] = target
        state['passes'] = 0
        state['last'] = time.time()
        report['activeFrame'] = frame['key']
        report['status'] = 'capturing'
        record()

    def tick(delta):
        try:
            # Give source/Nanite geometry time to register and stream, then
            # refresh three times before the final synchronous depth readback.
            if time.time() - state['last'] < 1.5:
                return
            state['last'] = time.time()
            capture.capture_scene()
            state['passes'] += 1
            if state['passes'] < 3:
                return
            frame = report['frames'][state['index']]
            samples = unreal.RenderingLibrary.read_render_target_raw_pixel_area(world, state['target'], 0, 0, frame['width'], frame['height'], normalize=False)
            values = array.array('f', (sample.r for sample in samples))
            if len(values) != frame['width'] * frame['height']:
                raise RuntimeError('Unexpected depth sample count: ' + str(len(values)))
            with open(frame['rawPath'], 'wb') as stream:
                values.tofile(stream)
            valid = sorted(v for v in values if math.isfinite(v) and 1 < v < 100000)
            if not valid:
                raise RuntimeError('No valid scene depth in ' + frame['key'])
            frame['depthCm'] = {'min': valid[0], 'median': valid[len(valid)//2], 'max': valid[-1], 'validSamples': len(valid)}
            frame['surfaceWorldZCm'] = {'min': frame['camera']['centerCm'][2]-valid[-1], 'max': frame['camera']['centerCm'][2]-valid[0]}
            record()
            state['index'] += 1
            if state['index'] == len(report['frames']):
                finish()
            else:
                setup_frame()
        except Exception:
            finish(traceback.format_exc())

    setup_frame()
    state['callback'] = unreal.register_slate_post_tick_callback(tick)
    builtins._searealm_depth_capture = (state, report, capture_actor, capture, hidden, tick, setup_frame, finish)
except Exception:
    finish(traceback.format_exc())
