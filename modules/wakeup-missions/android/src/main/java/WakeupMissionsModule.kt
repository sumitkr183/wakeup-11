package expo.modules.wakeupmissions

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Sensors for wake-up missions (Android):
 * - `PoseCameraView`: front camera + ML Kit pose detection, for the dance and squats missions.
 * - `SpotCameraView`: back camera brightness grid, for the photo mission.
 * - `startPitch` / `onPitch`: microphone pitch detection, for the sing mission.
 * Everything runs on the phone; no images or audio are stored or uploaded.
 */
class WakeupMissionsModule : Module() {
  private var pitch: PitchListener? = null

  override fun definition() = ModuleDefinition {
    Name("WakeupMissions")

    Events("onPitch")

    Function("startPitch") {
      val listener = pitch ?: PitchListener { frame -> sendEvent("onPitch", frame) }.also { pitch = it }
      listener.start()
    }

    Function("stopPitch") {
      pitch?.stop()
      pitch = null
    }

    OnDestroy {
      pitch?.stop()
      pitch = null
    }

    View(PoseCameraView::class) {
      Events("onPose", "onCameraError")

      Prop("active") { view: PoseCameraView, active: Boolean ->
        view.setActive(active)
      }
    }

    View(SpotCameraView::class) {
      Name("SpotCameraView")
      Events("onFrame", "onCameraError")

      Prop("active") { view: SpotCameraView, active: Boolean ->
        view.setActive(active)
      }
    }
  }
}
