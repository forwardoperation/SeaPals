"""Review-only PBR mosaic on copied Unreal floor materials; no asset/map saves.

Called by render-original-reference.py after the saved map is loaded. Original
master graphs and instance overrides are duplicated intact into unique unsaved
packages. Only those copies and live component material slots are changed.
Texture height influences blend boundaries only: no displacement/WPO is added.
"""
import hashlib
import json
import math
import uuid
from pathlib import Path
import unreal

LIB = unreal.MaterialEditingLibrary
TOOLS = unreal.AssetToolsHelpers.get_asset_tools()
_KEEP_ALIVE = []
_OVERRIDES = []
VERSION = 'reef-coral-floor-blend-v1'
SOURCE_TARGETS = {
    'MI_Carbonate_Sand': 'sand',
    'MI_Limestone_ScannedPBR': 'limestone',
}

WEIGHT_CODE = r'''
struct ReefPatchNoise {
  float hash(float2 p) { return frac(sin(dot(p,float2(127.1,311.7)))*43758.5453123); }
  float noise(float2 p) {
    float2 i=floor(p), f=frac(p), u=f*f*(3.0-2.0*f);
    return lerp(lerp(hash(i),hash(i+float2(1,0)),u.x),
      lerp(hash(i+float2(0,1)),hash(i+float2(1,1)),u.x),u.y);
  }
  float fbm(float2 p) {
    return .57*noise(p)+.29*noise(p*2.03+float2(19.1,7.7))
      +.14*noise(p*4.07+float2(3.2,23.4));
  }
};
ReefPatchNoise n;
float2 p=(World.xy-float2(21600.0,-50500.0))*.01;
float2 q=p/max(PatchMeters,.25)+float2(Seed*.017,Seed*.031);
float2 warp=float2(n.fbm(q*.63+float2(11.8,4.2)),n.fbm(q*.63+float2(37.4,17.9)))-.5;
float2 warped=q+warp*Warp;
float field=n.fbm(warped);
float selector=n.fbm(warped*.79+float2(87.4,53.8));
float3 v;
if(VariantCount<2.5) {
  float choose=smoothstep(.39,.61,selector);
  v=float3(1.0-choose,choose,0.0);
} else {
  float a=1.0-smoothstep(.30,.44,selector);
  float c=smoothstep(.56,.70,selector);
  v=float3(a,max(0.0,1.0-a-c),c);
}
float variantHeight=dot(v,float3(H1,H2,H3));
float heightEdge=(variantHeight-H0)*HeightBlend;
float grain=(n.noise(p/.24+float2(Seed*.13,Seed*.07))-.5)*.035;
float overlay=smoothstep(Threshold-Edge,Threshold+Edge,field+heightEdge+grain)*MaxBlend;
return float4(1.0-overlay,v*overlay);
'''

def _enum(cls, spelling):
    wanted = spelling.replace('_', '').lower()
    for name in dir(cls):
        if name.replace('_', '').lower() == wanted:
            return getattr(cls, name)
    raise RuntimeError('Missing enum: ' + spelling)

def _expression(material, cls, **props):
    node = LIB.create_material_expression(material, cls)
    for key, value in props.items():
        node.set_editor_property(key, value)
    return node

def _connect(source, output, target, pin):
    if pin == '@first':
        pin = str(LIB.get_material_expression_input_names(target)[0])
    if not LIB.connect_material_expressions(source, output, target, pin):
        raise RuntimeError('Failed graph connection: ' + target.get_name() + '.' + pin)

def _constant(material, value):
    return _expression(material, unreal.MaterialExpressionConstant, r=float(value)), ''

def _custom(material, description, code, inputs, dimensions):
    pins = []
    for name in inputs:
        pin = unreal.CustomInput()
        pin.set_editor_property('input_name', name)
        pins.append(pin)
    node = _expression(material, unreal.MaterialExpressionCustom, description=description,
        code=code, inputs=pins, output_type=_enum(unreal.CustomMaterialOutputType, 'CMOT_FLOAT' + str(dimensions)))
    for name, (source, output) in inputs.items():
        _connect(source, output, node, name)
    return node, ''

def _root(material, property_, fallback):
    node = LIB.get_material_property_input_node(material, property_)
    if node:
        return node, LIB.get_material_property_input_node_output_name(material, property_)
    if isinstance(fallback, tuple):
        return _expression(material, unreal.MaterialExpressionConstant3Vector,
                           constant=unreal.LinearColor(*fallback, 1.0)), ''
    return _constant(material, fallback)

def _texture(material, path, sampler, uv, name):
    texture = unreal.load_asset(path)
    if not isinstance(texture, unreal.Texture2D):
        raise ValueError('Missing mapped Texture2D: ' + path)
    node = _expression(material, unreal.MaterialExpressionTextureSampleParameter2D,
        parameter_name=name, texture=texture, sampler_type=_enum(unreal.MaterialSamplerType, sampler),
        sampler_source=_enum(unreal.SamplerSourceMode, 'SSM_WRAP_WORLD_GROUP_SETTINGS'))
    _connect(*uv, node, '@first')
    return node

def _data_texture(material, path, uv, name):
    """Recover raw mask values without changing the pack's authored textures.

    Several ORM maps and all displacement maps are tagged sRGB in this pack.
    A compatible Color sample must decode them first; the inverse transfer
    below recovers their encoded scalar values. Non-sRGB maps stay linear.
    """
    texture = unreal.load_asset(path)
    srgb = bool(texture.get_editor_property('srgb'))
    compression = texture.get_editor_property('compression_settings')
    sampler = 'SAMPLERTYPE_COLOR' if srgb else (
        'SAMPLERTYPE_MASKS' if compression == unreal.TextureCompressionSettings.TC_MASKS
        else 'SAMPLERTYPE_LINEAR_COLOR')
    sample = _texture(material, path, sampler, uv, name)
    output = (sample, 'RGB')
    if srgb:
        output = _custom(material, 'Recover raw data from authored sRGB map; source unchanged',
            'float3 low=C*12.92;float3 high=1.055*pow(max(C,0.0),1.0/2.4)-.055;'
            'return saturate(lerp(low,high,step(.0031308,C)));', {'C':output}, 3)
    return output, {'path':path,'srgb':srgb,'compression':str(compression),
        'sampler':sampler,'rawValuesRecoveredFromSrgb':srgb,'sourceModified':False}

def _channel(material, value, channel):
    return _custom(material, 'Scalar data channel '+channel, 'return D.'+channel+';', {'D':value}, 1)

def _validate(config):
    variants = config.get('variants', [])
    if len(variants) not in (2, 3):
        raise ValueError('Map exactly two or three inspected Fab variants before rendering.')
    for index, variant in enumerate(variants):
        for role in ('baseColor', 'normal', 'orm', 'height'):
            path = variant.get(role)
            if not isinstance(path, str) or not path.startswith('/Game/'):
                raise ValueError('Missing explicit texture path: variants[%d].%s' % (index, role))
            if not isinstance(unreal.load_asset(path), unreal.Texture2D):
                raise ValueError('Texture is not installed: ' + path)
        if not .05 <= float(variant.get('uvScale', 1)) <= 20:
            raise ValueError('Invalid variant UV scale')
    if not .25 <= float(config.get('patchSizeMeters', 2.4)) <= 20:
        raise ValueError('Invalid patch size in metres')

def _copy_material(source, target, variants, config, package):
    parent = source
    while isinstance(parent, unreal.MaterialInstance):
        parent = parent.get_editor_property('parent')
    if not isinstance(parent, unreal.Material) or parent.get_editor_property('use_material_attributes'):
        raise ValueError('Review builder expects the audited direct-output source master.')
    material = TOOLS.duplicate_asset('M_' + target + '_CoralBlend', package, parent)
    instance = TOOLS.duplicate_asset('MI_' + target + '_CoralBlend', package, source)
    if not material or not instance:
        raise RuntimeError('Cannot create unsaved review material copies')
    if not material.get_path_name().startswith(package) or not instance.get_path_name().startswith(package):
        raise RuntimeError('Review material escaped its unique package')
    _KEEP_ALIVE.extend([material, instance])
    LIB.set_material_instance_parent(instance, material)
    # Capture connected outputs before adding new nodes. These retain every
    # original function, source texture parameter and per-instance override.
    roots = {
        'color': _root(material, unreal.MaterialProperty.MP_BASE_COLOR, (.5,.5,.5)),
        'normal': _root(material, unreal.MaterialProperty.MP_NORMAL, (0,0,1)),
        'roughness': _root(material, unreal.MaterialProperty.MP_ROUGHNESS, .8),
        'ao': _root(material, unreal.MaterialProperty.MP_AMBIENT_OCCLUSION, 1),
    }
    base_height = None
    for node in LIB.get_material_expressions(material):
        if not isinstance(node, unreal.MaterialExpressionTextureSampleParameter2D):
            continue
        if str(node.get_editor_property('parameter_name')) == 'HeightTexture':
            base_height = (node, 'R')
            break
    base_height = base_height or _constant(material, .5)
    uv0 = _expression(material, unreal.MaterialExpressionTextureCoordinate, coordinate_index=0)
    world = _expression(material, unreal.MaterialExpressionWorldPosition)
    layers = []
    data_maps = []
    for index, variant in enumerate(variants):
        angle = math.radians(float(variant.get('rotationDegrees', 0)))
        cosine, sine = math.cos(angle), math.sin(angle)
        scale = float(variant.get('uvScale', 1))
        uv = _custom(material, 'Variant %d UV: preserve 2m source tiling' % index,
            'float2 p=UV*%.9f;return float2(p.x*%.9f-p.y*%.9f,p.x*%.9f+p.y*%.9f)+float2(%.5f,%.5f);'
            % (scale,cosine,sine,sine,cosine,index*.137,index*.293), {'UV':(uv0,'')}, 2)
        prefix = '__ReefBlend%d_' % index
        color = _texture(material, variant['baseColor'], 'SAMPLERTYPE_COLOR', uv, prefix+'Color')
        normal = _texture(material, variant['normal'], 'SAMPLERTYPE_NORMAL', uv, prefix+'Normal')
        orm, orm_info = _data_texture(material, variant['orm'], uv, prefix+'ORM')
        height, height_info = _data_texture(material, variant['height'], uv, prefix+'Height')
        data_maps.extend([orm_info,height_info])
        rotated_normal = _custom(material, 'Rotate sampled tangent normal back with its UV',
            'return normalize(float3(N.x*%.9f+N.y*%.9f,-N.x*%.9f+N.y*%.9f,max(N.z,.05)));'
            % (cosine,sine,sine,cosine), {'N':(normal,'RGB')}, 3)
        layers.append({'color':(color,'RGB'),'normal':rotated_normal,
            'roughness':_channel(material,orm,'g'),'ao':_channel(material,orm,'r'),
            'height':_channel(material,height,'r')})
    # Pad a two-variant setup with a zero-weight duplicate; sampler reuse is
    # optimized by the material compiler and no third asset is assumed.
    if len(layers) == 2:
        layers.append(layers[-1])
    controls = config.get('targets', {}).get(target, {})
    inputs = {'World':(world,''), 'H0':base_height,
              **{'H%d' % (i+1):layer['height'] for i,layer in enumerate(layers)}}
    values = {'Seed': config.get('seed',2718), 'PatchMeters':config.get('patchSizeMeters',2.4),
              'Warp':config.get('warpStrength',1.4), 'Edge':config.get('edgeWidth',.09),
              'HeightBlend':config.get('heightBlend',.20), 'VariantCount':len(variants),
              'Threshold':controls.get('threshold',.67 if target=='sand' else .54),
              'MaxBlend':controls.get('maxBlend',.65 if target=='sand' else 1)}
    for name, value in values.items():
        inputs[name] = _constant(material, value)
    weights = _custom(material, 'Seeded world-space warped mosaic and height-aware boundaries', WEIGHT_CODE, inputs, 4)
    for key, property_, dimensions in [('color',unreal.MaterialProperty.MP_BASE_COLOR,3),
          ('normal',unreal.MaterialProperty.MP_NORMAL,3),('roughness',unreal.MaterialProperty.MP_ROUGHNESS,1),
          ('ao',unreal.MaterialProperty.MP_AMBIENT_OCCLUSION,1)]:
        blend_inputs = {'W':weights,'Base':roots[key],**{'V%d'%(i+1):layer[key] for i,layer in enumerate(layers)}}
        expression = 'Base*W.x+V1*W.y+V2*W.z+V3*W.w'
        code = 'return normalize(%s);' % expression if key=='normal' else 'return %s;' % expression
        blended = _custom(material,'Source-preserving '+key+' mosaic',code,blend_inputs,dimensions)
        if not LIB.connect_material_property(*blended, property_):
            raise RuntimeError('Cannot connect blended output: ' + key)
    errors = list(LIB.recompile_material(material) or [])
    if errors:
        raise RuntimeError('Review material compile errors: ' + '\n'.join(str(e) for e in errors))
    LIB.update_material_instance(instance)
    return instance, {'sourceInstance':source.get_path_name(),'sourceMaster':parent.get_path_name(),
        'reviewInstance':instance.get_path_name(),'reviewMaster':material.get_path_name(),'controls':values,
        'dataMaps':data_maps,'newTextureSamplerSource':'Shared Wrap',
        'sourceHeightUsedOnlyForBlend':True,'geometryChanged':False,'sourceSaved':False}

def apply_coral_floor_blend(config_path, actors):
    """Apply an explicitly mapped review recipe in memory and return provenance."""
    raw = Path(config_path).read_bytes()
    config = json.loads(raw)
    _validate(config)
    package = '/Game/__SeaRealmReviewSession_' + uuid.uuid4().hex[:10]
    provenance = {'version':VERSION,'configSha256':hashlib.sha256(raw).hexdigest(),
        'sourceAssetsSaved':False,'mapSaved':False,'geometryChanged':False,
        'heightFieldsReusable':True,'reviewPackage':package,'variants':config['variants'],
        'materials':[],'components':[]}
    copies = {}
    for actor in actors:
        for component in actor.get_components_by_class(unreal.StaticMeshComponent):
            mesh = component.get_editor_property('static_mesh')
            if not mesh or '/CinematicReef/Terrain/' not in mesh.get_path_name():
                continue
            for slot in range(component.get_num_materials()):
                source = component.get_material(slot)
                target = SOURCE_TARGETS.get(source.get_name() if source else '')
                if target is None:
                    continue
                path = source.get_path_name()
                if path not in copies:
                    copies[path], details = _copy_material(source,target,config['variants'],config,package)
                    provenance['materials'].append(details)
                _OVERRIDES.append((component,slot,source))
                component.set_material(slot,copies[path])
                provenance['components'].append({'actor':actor.get_actor_label(),'mesh':mesh.get_path_name(),
                    'slot':slot,'sourceMaterial':path,'reviewMaterial':copies[path].get_path_name(),'target':target})
    if not provenance['components']:
        raise RuntimeError('No audited Moorea terrain components were found')
    _KEEP_ALIVE.extend(copies.values())
    return provenance

def restore_coral_floor_blend():
    """Restore live slots if a caller retains the editor session for review."""
    while _OVERRIDES:
        component,slot,source = _OVERRIDES.pop()
        component.set_material(slot,source)
