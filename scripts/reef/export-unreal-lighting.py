"""Export original caustic textures and inspect light graphs; never save source assets."""
import json
from pathlib import Path
import unreal

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'artifacts/reef-lighting'
OUT.mkdir(parents=True, exist_ok=True)
LIB = unreal.MaterialEditingLibrary

def plain(value):
    if value is None or isinstance(value, (bool, str, float, int)):
        return value
    if isinstance(value, unreal.Object):
        return value.get_path_name()
    if isinstance(value, (unreal.LinearColor, unreal.Color)):
        return [value.r, value.g, value.b, value.a]
    if isinstance(value, unreal.Vector):
        return [value.x, value.y, value.z]
    if isinstance(value, unreal.Rotator):
        return [value.pitch, value.yaw, value.roll]
    return str(value)

def props(obj, names):
    out = {}
    for name in names:
        try:
            out[name] = plain(obj.get_editor_property(name))
        except Exception:
            pass
    return out

report = {'sourceProject': 'C:/UnrealProjects/Ocean/Ocean.uproject', 'sourceAssetsSaved': False,
          'materials': [], 'textures': [], 'lights': [], 'fog': [], 'postprocess': []}
textures = {}
for path in ['/Game/Materials/M_Caustics', '/Game/UnderwaterLighting/M_PP_UnderwaterLightShafts']:
    material = unreal.load_asset(path)
    row = {'path': material.get_path_name(), 'properties': props(material, ['material_domain', 'blendable_location', 'blend_mode']), 'nodes': [],
           'scalarDefaults': {str(n): LIB.get_material_default_scalar_parameter_value(material, n) for n in LIB.get_scalar_parameter_names(material)},
           'vectorDefaults': {str(n): plain(LIB.get_material_default_vector_parameter_value(material, n)) for n in LIB.get_vector_parameter_names(material)}}
    row['emissiveRoot'] = plain(LIB.get_material_property_input_node(material, unreal.MaterialProperty.MP_EMISSIVE_COLOR))
    for node in LIB.get_material_expressions(material):
        names = list(LIB.get_material_expression_input_names(node))
        inputs = list(LIB.get_inputs_for_material_expression(material, node))
        node_row = {'path': node.get_path_name(), 'class': node.get_class().get_name(),
                    'inputs': [{'pin': names[i] if i < len(names) else str(i), 'node': plain(v)} for i, v in enumerate(inputs)],
                    'properties': props(node, ['desc', 'parameter_name', 'default_value', 'texture', 'sampler_type',
                       'speed_x', 'speed_y', 'fractional_part', 'const_coordinate', 'coordinate_index', 'u_tiling', 'v_tiling',
                       'r', 'g', 'b', 'a', 'constant', 'const_a', 'const_b', 'const_exponent', 'const_base', 'const_period',
                       'period', 'override_period', 'ignore_pause', 'code', 'output_type', 'world_position_shader_offset',
                       'normalize', 'component', 'material_function', 'noise_function', 'scale', 'levels', 'quality'])}
        row['nodes'].append(node_row)
        # NullRHI has no compiled material resource, so GetUsedTextures may be
        # empty. The saved expression's texture reference is authoritative.
        if node_row['properties'].get('texture'):
            texture = unreal.load_asset(node_row['properties']['texture'])
            textures[texture.get_path_name()] = texture
    for texture in LIB.get_used_textures(material):
        textures[texture.get_path_name()] = texture
    report['materials'].append(row)

instance = unreal.load_asset('/Game/UnderwaterLighting/MI_UnderwaterLightShafts')
report['shaftInstance'] = {'path': instance.get_path_name(),
    'scalars': {str(n): LIB.get_material_instance_scalar_parameter_value(instance, n) for n in LIB.get_scalar_parameter_names(instance)},
    'vectors': {str(n): plain(LIB.get_material_instance_vector_parameter_value(instance, n)) for n in LIB.get_vector_parameter_names(instance)}}

for path, texture in textures.items():
    filename = OUT / (texture.get_name() + '.png')
    task = unreal.AssetExportTask()
    task.set_editor_property('object', texture)
    task.set_editor_property('filename', str(filename))
    task.set_editor_property('automated', True)
    task.set_editor_property('prompt', False)
    task.set_editor_property('replace_identical', True)
    task.set_editor_property('exporter', unreal.TextureExporterPNG())
    success = unreal.Exporter.run_asset_export_task(task)
    report['textures'].append({'source': path, 'output': str(filename), 'success': bool(success),
        'properties': props(texture, ['srgb', 'compression_settings', 'address_x', 'address_y', 'filter', 'lod_group', 'flip_green_channel']),
        'errors': list(task.get_editor_property('errors'))})

unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level('/Game/CinematicReef/Maps/Moorea_ForeReef')
for actor in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
    for light in actor.get_components_by_class(unreal.DirectionalLightComponent):
        report['lights'].append({'actor': actor.get_actor_label(), 'rotation': plain(actor.get_actor_rotation()), 'properties': props(light,
            ['intensity', 'light_color', 'light_function_material', 'light_function_scale', 'light_function_fade_distance',
             'light_function_disabled_brightness', 'volumetric_scattering_intensity', 'cast_volumetric_shadow',
             'enable_light_shaft_occlusion', 'occlusion_mask_darkness', 'occlusion_depth_range', 'enable_light_shaft_bloom',
             'bloom_scale', 'bloom_threshold', 'bloom_max_brightness', 'light_shaft_override_direction', 'light_source_angle'])})
    for fog in actor.get_components_by_class(unreal.ExponentialHeightFogComponent):
        report['fog'].append({'actor': actor.get_actor_label(), 'location': plain(actor.get_actor_location()), 'properties': props(fog,
            ['visible', 'fog_density', 'fog_height_falloff', 'fog_inscattering_luminance', 'fog_max_opacity', 'start_distance',
             'enable_volumetric_fog', 'volumetric_fog_scattering_distribution', 'volumetric_fog_albedo',
             'volumetric_fog_emissive', 'volumetric_fog_extinction_scale', 'volumetric_fog_distance',
             'volumetric_fog_start_distance', 'volumetric_fog_near_fade_in_distance'])})
    if isinstance(actor, unreal.PostProcessVolume):
        settings = actor.get_editor_property('settings')
        blendables = settings.get_editor_property('weighted_blendables').get_editor_property('array')
        report['postprocess'].append({'actor': actor.get_actor_label(), 'properties': props(actor, ['enabled', 'blend_weight', 'unbound']),
            'blendables': [{'weight': item.get_editor_property('weight'), 'object': plain(item.get_editor_property('object'))} for item in blendables]})

(OUT / 'source-lighting.json').write_text(json.dumps(report, indent=2))
print('SEAREALM_LIGHTING_EXPORT_COMPLETE', len(report['textures']))
