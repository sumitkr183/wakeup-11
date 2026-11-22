package expo.modules.wakeupmissions

import android.content.Context
import android.os.SystemClock
import android.util.Log
import android.util.Size
import androidx.annotation.OptIn
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.pose.Pose
import com.google.mlkit.vision.pose.PoseDetection
import com.google.mlkit.vision.pose.PoseDetector
import com.google.mlkit.vision.pose.defaults.PoseDetectorOptions
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Front-camera preview that runs ML Kit pose detection on every frame and
 * sends the 33 body landmarks to JS (`onPose`), normalised to 0..1 of the
 * upright camera image. Frames are analysed in memory and never saved.
 */
class PoseCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // React Native doesn't lay out views it didn't create; let Android size the preview.
  override val shouldUseAndroidLayout = true

  private val onPose by EventDispatcher()
  private val onCameraError by EventDispatcher()

  private val previewView = PreviewView(context).apply {
    scaleType = PreviewView.ScaleType.FILL_CENTER
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
  }
  @Volatile private var detector: PoseDetector? = null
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
    if (detector == null) {
      detector = PoseDetection.getClient(
        PoseDetectorOptions.Builder().setDetectorMode(PoseDetectorOptions.STREAM_MODE).build(),
      )
    }

    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      try {
        val provider = future.get()
        cameraProvider = provider
        if (!active || !isAttachedToWindow) return@addListener

        val selector = if (provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA)) {
          CameraSelector.DEFAULT_FRONT_CAMERA
        } else {
          CameraSelector.DEFAULT_BACK_CAMERA
        }

        val preview = Preview.Builder().build().also {
          it.setSurfaceProvider(previewView.surfaceProvider)
        }
        val analysis = ImageAnalysis.Builder()
          .setResolutionSelector(
            ResolutionSelector.Builder()
              .setResolutionStrategy(
                ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER),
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
    detector?.close()
    detector = null
  }

  @OptIn(ExperimentalGetImage::class)
  private fun analyze(proxy: ImageProxy) {
    val mediaImage = proxy.image
    val poseDetector = detector
    val now = SystemClock.elapsedRealtime()
    if (mediaImage == null || poseDetector == null || now - lastEmitAt < MIN_FRAME_INTERVAL_MS) {
      proxy.close()
      return
    }
    lastEmitAt = now

    val rotation = proxy.imageInfo.rotationDegrees
    val uprightWidth = if (rotation % 180 == 0) proxy.width else proxy.height
    val uprightHeight = if (rotation % 180 == 0) proxy.height else proxy.width
    val image = InputImage.fromMediaImage(mediaImage, rotation)

    poseDetector.process(image)
      .addOnSuccessListener { pose -> emit(pose, uprightWidth, uprightHeight, now) }
      .addOnFailureListener { error -> Log.w(TAG, "Pose detection failed", error) }
      .addOnCompleteListener { proxy.close() }
  }

  private fun emit(pose: Pose, width: Int, height: Int, timestamp: Long) {
    val landmarks = pose.allPoseLandmarks.map { landmark ->
      mapOf(
        "type" to landmark.landmarkType,
        "x" to (landmark.position.x / width).toDouble(),
        "y" to (landmark.position.y / height).toDouble(),
        "p" to landmark.inFrameLikelihood.toDouble(),
      )
    }
    post {
      onPose(
        mapOf(
          "landmarks" to landmarks,
          "width" to width,
          "height" to height,
          "timestamp" to timestamp,
        ),
      )
    }
  }

  companion object {
    private const val TAG = "WakeupPose"
    /** About 15 frames a second is plenty to measure dancing and saves battery. */
    private const val MIN_FRAME_INTERVAL_MS = 66L
  }
}
