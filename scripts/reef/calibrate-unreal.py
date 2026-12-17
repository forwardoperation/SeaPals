"""Measure saved reef placement bounds and lighting, without changing source assets."""
import json
import math
from pathlib import Path
import unreal

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'artifacts/reef-calibration'
OUT.mkdir(parents=True, exist_ok=True)
MAP = '/Game/CinematicReef/Maps/Moorea_ForeReef'
unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level(MAP)
actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()

def vec(v):
    return [float(v.x), float(v.y), float(v.z)]

def prop(obj, name):
    try:
        v = obj.get_editor_property(name)
        if v is None or isinstance(v, (str, bool, int, float)):
            return v
        if isinstance(v, unreal.Object):
            return v.get_path_name()
        if isinstance(v, (unreal.Color, unreal.LinearColor)):
            return [v.r, v.g, v.b, v.a]
        if isinstance(v, unreal.Vector):
            return vec(v)
        return str(v)
    except Exception:
        return None

def bounds(mesh, transform):
    b = mesh.get_bounds()
    center, extent = b.origin, b.box_extent
    pts = [transform.transform_location(unreal.Vector(center.x + sx*extent.x, center.y + sy*extent.y, center.z + sz*extent.z))
           for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    minimum = [min(getattr(p, axis) for p in pts) for axis in ('x','y','z')]
    maximum = [max(getattr(p, axis) for p in pts) for axis in ('x','y','z')]
    size = [maximum[i]-minimum[i] for i in range(3)]
    scale = vec(transform.scale3d)
    intrinsic = [2*getattr(extent, axis)*abs(scale[i]) for i, axis in enumerate(('x','y','z'))]
    return {'positionCm': vec(transform.translation), 'scale': scale,
            'worldMinCm': minimum, 'worldMaxCm': maximum, 'worldSizeCm': size,
            'horizontalAabbDiameterCm': max(size[:2]), 'worldHeightCm': size[2],
            'intrinsicHorizontalSpanCm': max(intrinsic[:2]), 'intrinsicHeightCm': intrinsic[2]}

rows = []
components = []
lights = []
fog = []
post = []
water = []
for actor in actors:
    label = actor.get_actor_label()
    for c in actor.get_components_by_class(unreal.StaticMeshComponent):
        mesh = c.get_editor_property('static_mesh')
        if not mesh or '/Corals/' not in mesh.get_path_name():
            continue
        key = actor.get_name() + '/' + c.get_name()
        tags = [str(tag) for tag in c.get_editor_property('component_tags')]
        materials = [c.get_material(i).get_path_name() if c.get_material(i) else None for i in range(c.get_num_materials())]
        count = c.get_instance_count() if isinstance(c, unreal.InstancedStaticMeshComponent) else 1
        local = mesh.get_bounds()
        components.append({'key': key, 'actor': label, 'component': c.get_name(), 'mesh': mesh.get_path_name(),
                           'tags': tags, 'materials': materials, 'count': count,
                           'localBoundsOriginCm': vec(local.origin), 'localBoundsSizeCm': [v*2 for v in vec(local.box_extent)],
                           'positiveBoundsExtension': prop(mesh, 'positive_bounds_extension'),
                           'negativeBoundsExtension': prop(mesh, 'negative_bounds_extension')})
        for index in range(count):
            t = c.get_instance_transform(index, world_space=True) if isinstance(c, unreal.InstancedStaticMeshComponent) else c.get_world_transform()
            rows.append({'componentKey': key, 'index': index, **bounds(mesh, t)})
    for light in actor.get_components_by_class(unreal.DirectionalLightComponent):
        lights.append({'actor': label, 'locationCm': vec(light.get_world_location()),
                       'propagationDirectionWorld': vec(light.get_forward_vector()),
                       'surfaceToLightDirectionWorld': [-v for v in vec(light.get_forward_vector())],
                       'lightRightWorld': vec(light.get_right_vector()), 'lightUpWorld': vec(light.get_up_vector()),
                       'rotation': str(light.get_world_rotation()),
                       'properties': {key: prop(light, key) for key in ['intensity', 'light_color', 'light_source_angle',
                           'light_function_scale', 'light_function_material', 'volumetric_scattering_intensity', 'cast_volumetric_shadow']}})
    for c in actor.get_components_by_class(unreal.ExponentialHeightFogComponent):
        fog.append({'actor': label, 'locationCm': vec(c.get_world_location()), 'properties': {key: prop(c, key) for key in [
            'visible', 'fog_density', 'fog_height_falloff', 'fog_inscattering_luminance', 'fog_max_opacity', 'start_distance',
            'enable_volumetric_fog', 'volumetric_fog_scattering_distribution', 'volumetric_fog_albedo', 'volumetric_fog_extinction_scale',
            'volumetric_fog_distance', 'volumetric_fog_start_distance', 'volumetric_fog_near_fade_in_distance']}})
    if isinstance(actor, unreal.PostProcessVolume):
        settings = actor.get_editor_property('settings')
        blendables = settings.get_editor_property('weighted_blendables').get_editor_property('array')
        post.append({'actor': label, 'enabled': prop(actor, 'enabled'), 'weight': prop(actor, 'blend_weight'),
                     'blendables': [{'weight': item.get_editor_property('weight'), 'object': prop(item, 'object')} for item in blendables],
                     'settings': {key: prop(settings, key) for key in ['auto_exposure_method', 'auto_exposure_bias', 'auto_exposure_apply_physical_camera_exposure',
                         'camera_iso', 'camera_shutter_speed', 'color_saturation', 'color_contrast', 'color_gain', 'scene_color_tint']}})
    if isinstance(actor, unreal.WaterBodyOcean):
        c = actor.get_component_by_class(unreal.WaterBodyOceanComponent)
        pps = c.get_editor_property('underwater_post_process_settings')
        water.append({'actor': label, 'underwaterPostProcessEnabled': prop(pps, 'enabled'),
                      'underwaterMaterial': prop(c, 'underwater_post_process_material')})

report = {'sourceMap': MAP, 'sourceAssetsSaved': False, 'units': 'centimetres', 'actorCount': len(actors),
          'components': components, 'placements': rows, 'directionalLights': lights, 'fog': fog, 'postProcessVolumes': post, 'water': water,
          'method': 'Transform all eight corners of each saved mesh bound by each actual instance world transform. Static-mesh bounds may include declared bounds extensions; this is not a surface-area or biological-size claim.'}
(OUT / 'source-calibration.json').write_text(json.dumps(report, indent=2))
print('SEAREALM_CALIBRATION_COMPLETE', len(rows), 'placements')
