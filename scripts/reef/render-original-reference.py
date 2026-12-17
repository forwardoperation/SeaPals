"""Render the saved full Unreal reef with transient top-down cameras.

Run in a separate full Editor process with ExecutePythonScript. No map, sequence,
mesh, material, or preset is saved. All changes are confined to this process.
"""
import builtins
import json
import os
import sys
import time
import traceback
from pathlib import Path
import unreal

ROOT = Path(__file__).resolve().parents[2]
HERO = os.environ.get("SEAREALM_REEF_HERO") == "1"
CLEAN = os.environ.get("SEAREALM_REEF_CLEAN") == "1"
ARENA = os.environ.get("SEAREALM_REEF_ARENA", "reef")
if ARENA not in ("reef", "deep", "ocean"):
    raise ValueError("Unknown capture arena")
OUTPUT = ROOT / ("artifacts/unreal-quality-" + ARENA if ARENA != "reef" else "artifacts/unreal-quality-clean-f8" if CLEAN else "artifacts/unreal-quality-hero-f8" if HERO else "artifacts/unreal-quality-reference")
if os.environ.get("SEAREALM_REEF_OUTPUT"):
    OUTPUT = Path(os.environ["SEAREALM_REEF_OUTPUT"]).resolve()
OUTPUT.mkdir(parents=True, exist_ok=True)
MODE = os.environ.get("SEAREALM_REEF_RENDER_MODE", "realtime")
MAP = "/Game/CinematicReef/Maps/Moorea_ForeReef"
SOURCE = Path("C:/UnrealProjects/Ocean/SourceArt/CinematicReef")
sys.path.insert(0, str(SOURCE / "pcg"))
from pt_delivery_settings import configure_pt_delivery

started = time.time()
status = {"status": "preparing", "sourceProject": "C:/UnrealProjects/Ocean/Ocean.uproject", "sourceMap": MAP,
          "sourceChangesSaved": False, "arena": ARENA, "jobs": []}

def record():
    status["elapsedSeconds"] = round(time.time() - started, 2)
    (OUTPUT / "render-status.json").write_text(json.dumps(status, indent=2))

try:
    unreal.EditorPythonScripting.set_keep_python_script_alive(True)
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level(MAP)
    subsystem = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    actors = list(subsystem.get_all_level_actors())
    if os.environ.get("SEAREALM_REEF_CORAL_BLEND") and ARENA != "ocean":
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from coral_floor_blend import apply_coral_floor_blend
        status["coralFloorBlend"] = apply_coral_floor_blend(
            os.environ["SEAREALM_REEF_CORAL_BLEND"], actors)
    status["savedActorCount"] = len(actors)
    status["savedPcgInstanceCount"] = sum(component.get_instance_count()
        for actor in actors if actor.get_actor_label() == "SR_CinematicReef_PCG"
        for component in actor.get_components_by_class(unreal.InstancedStaticMeshComponent))
    source_camera = next(actor for actor in actors if actor.get_actor_label() == "Moorea_Diver_Camera")
    source_component = source_camera.get_cine_camera_component()
    if CLEAN:
        status["renderOnlyArtDirection"] = {"lights": [], "reason": "Clean source-detail base for client-side animated caustics"}
        for actor in actors:
            for light in actor.get_components_by_class(unreal.DirectionalLightComponent):
                material = light.get_editor_property("light_function_material")
                prior_angle = light.get_editor_property("light_source_angle")
                status["renderOnlyArtDirection"]["lights"].append({
                    "actor": actor.get_actor_label(), "originalLightFunction": material.get_path_name() if material else None,
                    "lightFunctionDisabled": True, "originalSourceAngle": prior_angle, "sourceAngle": 8.0,
                    "unchangedIntensity": light.get_editor_property("intensity")})
                light.set_editor_property("light_function_material", None)
                light.set_editor_property("light_source_angle", 8.0)
    camera_center = [20700, -49000, -300] if HERO else [21600, -50500, -300]
    if ARENA == "deep":
        camera_center = [23000, -49000, -300]
        status["arenaArtDirection"] = {"description": "Night-lit eastern bank of the original reef; not a separately authored abyss biome", "sunLux": 8000, "sunLinearColor": [0.2, 0.45, 1.0], "skyIntensity": 0.24}
        for actor in actors:
            for light in actor.get_components_by_class(unreal.DirectionalLightComponent):
                light.set_intensity(8000)
                light.set_light_color(unreal.LinearColor(r=0.2, g=0.45, b=1.0))
            for sky in actor.get_components_by_class(unreal.SkyLightComponent):
                sky.set_intensity(0.24)
    elif ARENA == "ocean":
        camera_center = [20700, -49000, 400]
        status["arenaArtDirection"] = {"description": "Original ocean surface viewed top-down with all seabed and reef meshes hidden in memory", "cameraAboveSurfaceCm": 400,
                                       "sunRotation": [-82, -45, 0], "waterParameters": []}
        for actor in actors:
            for light in actor.get_components_by_class(unreal.DirectionalLightComponent):
                actor.set_actor_rotation(unreal.Rotator(pitch=-82, yaw=-45, roll=0), False)
                light.set_editor_property("light_source_angle", 4.0)
            if isinstance(actor, unreal.WaterBodyOcean):
                water = actor.get_component_by_class(unreal.WaterBodyOceanComponent)
                material = water.get_editor_property("water_material")
                values = {"Water Specular": 0.55, "Water Roughness": 0.08, "Default Near Normal Strength": 0.65,
                          "Default Distant Normal Strength": 0.45}
                prior = {name: unreal.MaterialEditingLibrary.get_material_instance_scalar_parameter_value(material, name) for name in values}
                for name, value in values.items():
                    unreal.MaterialEditingLibrary.set_material_instance_scalar_parameter_value(material, name, value)
                unreal.MaterialEditingLibrary.update_material_instance(material)
                status["arenaArtDirection"]["waterParameters"].append({"material": material.get_path_name(), "prior": prior, "overrides": values})
    queue = unreal.MoviePipelineQueue()
    sequences = {}
    for shape, width, height, ortho_width, sequence_name in [
        ("portrait", 1080, 1920, 2800.0 if HERO else 4500.0, "LS_Moorea_ReefPatrol"),
        ("landscape", 1920, 1080, 4000.0 if ARENA == "deep" else 5000.0 if HERO else 7000.0, "LS_Moorea_ReefSchool"),
    ]:
        camera = subsystem.spawn_actor_from_class(unreal.CameraActor, unreal.Vector(*camera_center))
        camera.set_actor_label("Transient_SeaRealm_Reference_" + shape)
        camera.set_actor_rotation(unreal.Rotator(pitch=-90, yaw=-90, roll=0), False)
        camera.set_editor_property("is_spatially_loaded", False)
        component = camera.get_component_by_class(unreal.CameraComponent)
        component.set_editor_property("projection_mode", unreal.CameraProjectionMode.ORTHOGRAPHIC)
        component.set_editor_property("ortho_width", ortho_width)
        component.set_editor_property("auto_calculate_ortho_planes", False)
        component.set_editor_property("ortho_near_clip_plane", 1.0)
        component.set_editor_property("ortho_far_clip_plane", 20000.0)
        component.set_editor_property("aspect_ratio", width / height)
        component.set_editor_property("constrain_aspect_ratio", True)
        camera_settings = source_component.get_editor_property("post_process_settings")
        # CineCamera applies CurrentAperture in UpdateCameraLens at runtime;
        # copying its stored settings alone loses that physical-exposure input.
        camera_settings.set_editor_property("override_depth_of_field_fstop", True)
        camera_settings.set_editor_property("depth_of_field_fstop", source_component.get_editor_property("current_aperture"))
        component.set_editor_property("post_process_settings", camera_settings)
        component.set_editor_property("post_process_blend_weight", source_component.get_editor_property("post_process_blend_weight"))
        sequence = unreal.load_asset("/Game/CinematicReef/Cinematics/" + sequence_name)
        # Existing animal animation bindings stay intact. Only this process's
        # camera cuts are replaced. Closing the process discards these changes.
        for track in list(sequence.get_tracks()):
            if isinstance(track, unreal.MovieSceneCameraCutTrack):
                sequence.remove_track(track)
        binding = sequence.add_possessable(camera)
        cut = sequence.add_track(unreal.MovieSceneCameraCutTrack).add_section()
        cut.set_range(sequence.get_playback_start(), sequence.get_playback_end())
        cut.set_camera_binding_id(sequence.get_binding_id(binding))
        sequences[shape] = (sequence, camera)
        right = camera.get_actor_right_vector()
        up = camera.get_actor_up_vector()
        status["jobs"].append({"name": shape + "-pathtraced", "renderer": "original path-traced still preset",
            "resolution": [width, height], "samples": 256, "frame": 24,
            "camera": {"projection": "orthographic", "centerCm": camera_center,
                       "orthoWidthCm": ortho_width, "orthoHeightCm": ortho_width * height / width,
                       "aspect": width / height, "pitch": -90, "yaw": -90, "roll": 0,
                       "fStop": source_component.get_editor_property("current_aperture"),
                       "screenRightWorldAxis": "+X", "screenUpWorldAxis": "-Y",
                       "screenRightVector": [right.x, right.y, right.z],
                       "screenUpVector": [up.x, up.y, up.z],
                       "nominalHeightAboveReefCm": camera_center[2] + 1600},
            "outputDirectory": str(OUTPUT / (shape + "-pathtraced")),
            "sequence": sequence.get_path_name()})
    status["jobs"][1]["name"] = "landscape-environment-pathtraced"
    status["jobs"][1]["environmentOnly"] = True
    status["jobs"][1]["outputDirectory"] = str(OUTPUT / "landscape-environment-pathtraced")
    environment_portrait = dict(status["jobs"][0])
    environment_portrait.update({"name": "portrait-environment-pathtraced", "environmentOnly": True,
                                "outputDirectory": str(OUTPUT / "portrait-environment-pathtraced")})
    status["jobs"].append(environment_portrait)
    # Deliver the reusable clean portrait before the optional animal reference.
    status["jobs"] = [status["jobs"][2], status["jobs"][1], status["jobs"][0]]
    if HERO:
        status["jobs"] = status["jobs"][:2]
    if MODE == "realtime":
        for request in status["jobs"]:
            request["name"] = request["name"].replace("pathtraced", "realtime")
            request["outputDirectory"] = str(OUTPUT / request["name"])
            request["renderer"] = "original realtime deferred MRQ preset"
            request["samples"] = 8
    for request in status["jobs"]:
        job = queue.allocate_new_job(unreal.MoviePipelineExecutorJob)
        job.set_editor_property("job_name", request["name"])
        job.set_editor_property("map", unreal.SoftObjectPath(MAP + ".Moorea_ForeReef"))
        job.set_editor_property("sequence", unreal.SoftObjectPath(request["sequence"]))
        config = job.get_configuration()
        is_pathtraced = request["name"].endswith("pathtraced")
        preset_name = "MRQ_Moorea_PT_4K_Still" if is_pathtraced else "MRQ_Moorea_Review"
        config.copy_from(unreal.load_asset("/Game/CinematicReef/Cinematics/" + preset_name))
        for setting in list(config.get_all_settings()):
            if isinstance(setting, unreal.MoviePipelineImageSequenceOutput_EXR):
                config.remove_setting(setting)
        config.find_or_add_setting_by_class(unreal.MoviePipelineImageSequenceOutput_PNG)
        aa = config.find_or_add_setting_by_class(unreal.MoviePipelineAntiAliasingSetting)
        aa.set_editor_property("spatial_sample_count", request["samples"] if is_pathtraced else 1)
        aa.set_editor_property("temporal_sample_count", 1 if is_pathtraced else 8)
        aa.set_editor_property("engine_warm_up_count", 32)
        aa.set_editor_property("render_warm_up_count", 8)
        if is_pathtraced:
            configure_pt_delivery(config, *request["resolution"], tile_count=2)
            # UE's documented dispatch partitioning prevents a single complex
            # ray-tracing dispatch from exceeding Windows' GPU timeout. This
            # changes scheduling, not geometry, materials, bounces or sampling.
            cvars = config.find_or_add_setting_by_class(unreal.MoviePipelineConsoleVariableSetting)
            cvars.add_or_update_console_variable("r.PathTracing.DispatchSize", 128.0)
            cvars.add_or_update_console_variable("r.PathTracing.FlushDispatch", 1.0)
            request["dispatchSize"] = 128
        out = config.find_or_add_setting_by_class(unreal.MoviePipelineOutputSetting)
        out.set_editor_property("output_resolution", unreal.IntPoint(*request["resolution"]))
        out.set_editor_property("output_directory", unreal.DirectoryPath(path=request["outputDirectory"]))
        out.set_editor_property("file_name_format", "{frame_number}")
        out.set_editor_property("zero_pad_frame_numbers", 5)
        out.set_editor_property("use_custom_playback_range", True)
        out.set_editor_property("custom_start_frame", 24)
        out.set_editor_property("custom_end_frame", 25)
    executor = unreal.MoviePipelinePIEExecutor()
    executor.set_allow_using_unsaved_levels(True)
    executor.set_is_rendering_offscreen(True)

    def done(executor, success):
        status["status"] = "complete" if success else "failed"
        status["success"] = bool(success)
        status["files"] = [str(path) for path in OUTPUT.rglob("*.png")]
        record()
        unreal.EditorPythonScripting.set_keep_python_script_alive(False)
        unreal.SystemLibrary.quit_editor()

    def error(executor, pipeline, fatal, message):
        status.setdefault("errors", []).append({"fatal": bool(fatal), "message": str(message)})
        record()

    def job_started(job):
        request = next(entry for entry in status["jobs"] if entry["name"] == job.get_editor_property("job_name"))
        if request.get("environmentOnly"):
            world = unreal.EditorLevelLibrary.get_game_world()
            hidden = []
            for actor in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.Actor):
                label = actor.get_actor_label()
                if (label.startswith("SR_CineFish_") or label.startswith("Moorea_Tripo")
                    or label == "Moorea_GreyReefShark"
                    or isinstance(actor, unreal.SkeletalMeshActor)
                    or actor.get_class().get_name() == "SeaRealmFishSchool"):
                    actor.set_actor_hidden_in_game(True)
                    hidden.append(label)
            request["animalsHiddenInMemory"] = hidden
            if ARENA == "ocean":
                hidden_reef = []
                for actor in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.Actor):
                    if isinstance(actor, (unreal.WaterBodyOcean, unreal.WaterZone)):
                        continue
                    if (actor.get_components_by_class(unreal.StaticMeshComponent)
                        or isinstance(actor, (unreal.Landscape, unreal.LandscapeStreamingProxy))):
                        actor.set_actor_hidden_in_game(True)
                        hidden_reef.append(actor.get_actor_label())
                request["seabedActorsHiddenInMemory"] = hidden_reef
        status["activeJob"] = request["name"]
        record()

    executor.on_executor_finished_delegate.add_callable_unique(done)
    executor.on_executor_errored_delegate.add_callable_unique(error)
    executor.on_individual_job_started_delegate.add_callable_unique(job_started)
    builtins._searealm_reference_render = (queue, executor, sequences, done, error, job_started)
    status["status"] = "rendering"
    record()
    executor.execute(queue)
except Exception:
    status["status"] = "error"
    status["error"] = traceback.format_exc()
    record()
    unreal.EditorPythonScripting.set_keep_python_script_alive(False)
    raise
