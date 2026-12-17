"""Inspect saved reef light and water parameters without editing assets."""
import json
from pathlib import Path
import unreal

unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level('/Game/CinematicReef/Maps/Moorea_ForeReef')
lib = unreal.MaterialEditingLibrary
rows = []
for actor in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
    for light in actor.get_components_by_class(unreal.LightComponent):
        material = light.get_editor_property('light_function_material')
        rows.append({'actor': actor.get_actor_label(), 'component': light.get_class().get_name(),
                     'intensity': light.get_editor_property('intensity'),
                     'lightFunction': material.get_path_name() if material else None,
                     'scalars': {str(name): lib.get_material_instance_scalar_parameter_value(material, name)
                                 for name in lib.get_scalar_parameter_names(material)} if isinstance(material, unreal.MaterialInstanceConstant) else {}})
    if isinstance(actor, unreal.WaterBodyOcean):
        component = actor.get_component_by_class(unreal.WaterBodyOceanComponent)
        material = component.get_editor_property('water_material')
        vectors = {}
        if isinstance(material, unreal.MaterialInstanceConstant):
            for name in lib.get_vector_parameter_names(material):
                value = lib.get_material_instance_vector_parameter_value(material, name)
                vectors[str(name)] = [value.r, value.g, value.b, value.a]
        rows.append({'actor': actor.get_actor_label(), 'waterMaterial': material.get_path_name() if material else None,
                     'scalars': {str(name): lib.get_material_instance_scalar_parameter_value(material, name)
                                 for name in lib.get_scalar_parameter_names(material)} if isinstance(material, unreal.MaterialInstanceConstant) else {},
                     'vectors': vectors})
out = Path(__file__).resolve().parents[2] / 'artifacts/unreal-quality-hero/lighting-inspection.json'
out.write_text(json.dumps(rows, indent=2))
print('SEAREALM_LIGHTING_INSPECTED', len(rows))
