package expo.modules.wakeupmissions

import android.content.Context
import android.os.SystemClock
import android.util.Log
import android.util.Size
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Back-camera preview for the photo mission. A few times a second it sends JS
 * a tiny 16x16 grid of brightness values (0..1) of the upright frame
 * (`onFrame`). JS saves that grid as the member's "spot" and later matches
 * live frames against it. No photo is taken, stored or uploaded.
 */
class SpotCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true

  private val onFrame by EventDispatcher()
  private val onCameraError by EventDispatcher()

  private val previewView = PreviewView(context).apply {
    scaleType = PreviewView.ScaleType.FILL_CENTER
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
  }
  private var analysisExecutor: ExecutorService? = null
  private var cameraProvider: ProcessCameraProvider? = null
  private var active = true
  private var lastEmitAt = 0L

  init {
    addView(previewView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  fun setActive(value: Boolean) {
    if (active == value) return
    active = value
    if (value && isAttachedToWindow) startCamera() else stopCamera()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (active) startCamera()
  }

  override fun onDetachedFromWindow() {
    stopCamera()
    super.onDetachedFromWindow()
  }

  private fun startCamera() {
    val lifecycleOwner = appContext.currentActivity as? LifecycleOwner
    if (lifecycleOwner == null) {
      onCameraError(mapOf("message" to "no_activity"))
      return
    }
    if (analysisExecutor == null) analysisExecutor = Executors.newSingleThreadExecutor()

    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      try {
        val provider = future.get()
        cameraProvider = provider
        if (!active || !isAttachedToWindow) return@addListener

        val selector = if (provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) {
          CameraSelector.DEFAULT_BACK_CAMERA
        } else {
          CameraSelector.DEFAULT_FRONT_CAMERA
        }

        val preview = Preview.Builder().build().also {
          it.setSurfaceProvider(previewView.surfaceProvider)
        }
        val analysis = ImageAnalysis.Builder()
          .setResolutionSelector(
            ResolutionSelector.Builder()
              .setResolutionStrategy(
                ResolutionStrategy(Size(320, 240), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER),
              )
              .build(),
          )
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .build()
        analysis.setAnalyzer(analysisExecutor!!) { proxy -> analyze(proxy) }

        provider.unbindAll()
        provider.bindToLifecycle(lifecycleOwner, selector, preview, analysis)
      } catch (error: Exception) {
        Log.w(TAG, "Could not start the camera", error)
        onCameraError(mapOf("message" to (error.message ?: "camera_unavailable")))
      }
    }, ContextCompat.getMainExecutor(context))
  }

  private fun stopCamera() {
    try {
      cameraProvider?.unbindAll()
    } catch (error: Exception) {
      Log.w(TAG, "Could not stop the camera", error)
    }
    analysisExecutor?.shutdown()
    analysisExecutor = null
  }

  private fun analyze(proxy: ImageProxy) {
    try {
      val now = SystemClock.elapsedRealtime()
      if (now - lastEmitAt < MIN_FRAME_INTERVAL_MS) return
      lastEmitAt = now

      val grid = brightnessGrid(proxy)
      post { onFrame(mapOf("grid" to grid, "timestamp" to now)) }
    } catch (error: Exception) {
      Log.w(TAG, "Frame analysis failed", error)
    } finally {
      proxy.close()
    }
  }

  /** Averages the luminance (Y) plane into GRID x GRID cells of the upright image. */
  private fun brightnessGrid(proxy: ImageProxy): List<Double> {
    val plane = proxy.planes[0]
    val buffer = plane.buffer
    val rowStride = plane.rowStride
    val pixelStride = plane.pixelStride
    val width = proxy.width
    val height = proxy.height
    val rotation = proxy.imageInfo.rotationDegrees

    val cells = ArrayList<Double>(GRID * GRID)
    for (gy in 0 until GRID) {
      for (gx in 0 until GRID) {
        var sum = 0
        for (sy in 0 until SAMPLES) {
          for (sx in 0 until SAMPLES) {
            // Point in the upright image, 0..1.
            val u = (gx + (sx + 0.5) / SAMPLES) / GRID
            val v = (gy + (sy + 0.5) / SAMPLES) / GRID
            // Back to sensor coordinates.
            val (nx, ny) = when (rotation) {
              90 -> Pair(v, 1 - u)
              180 -> Pair(1 - u, 1 - v)
              270 -> Pair(1 - v, u)
              else -> Pair(u, v)
            }
            val px = (nx * (width - 1)).toInt().coerceIn(0, width - 1)
            val py = (ny * (height - 1)).toInt().coerceIn(0, height - 1)
            sum += buffer.get(py * rowStride + px * pixelStride).toInt() and 0xFF
          }
        }
        cells.add(sum / (SAMPLES * SAMPLES * 255.0))
      }
    }
    return cells
  }

  companion object {
    private const val TAG = "WakeupSpot"
    private const val GRID = 16
    private const val SAMPLES = 4
    /** Four frames a second is enough to match a still scene. */
    private const val MIN_FRAME_INTERVAL_MS = 250L
  }
}
