package com.lifelink

import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import androidx.core.app.NotificationCompat
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class DevicePackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
        if (name == DeviceModule.NAME) DeviceModule(reactContext) else null

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(DeviceModule.NAME to ReactModuleInfo(
            DeviceModule.NAME, DeviceModule::class.java.name, false, false, false, false
        ))
    }
}

@Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
class DeviceModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    companion object {
        const val NAME = "LifelinkDevice"
        private const val PICK_REPORT = 4912
        private const val CHANNEL = "blood_requests"
    }

    override fun getName() = NAME
    override fun getConstants() = mapOf("origin" to BuildConfig.LIFELINK_ORIGIN)
    private val main = Handler(Looper.getMainLooper())
    private val notifications = context.getSystemService(NotificationManager::class.java)
    private val locations = context.getSystemService(LocationManager::class.java)
    private var pendingPick: Promise? = null
    private var pendingLocation: Promise? = null

    private val fileListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != PICK_REPORT) return
            val result = pendingPick ?: return
            pendingPick = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                result.resolve(null)
                return
            }
            // Metadata may come from a remote document provider. Keep it off the UI thread.
            Thread {
                try {
                    val resolver = context.contentResolver
                    val mime = resolver.getType(uri)
                    val extension = when (mime) {
                        "application/pdf" -> "pdf"
                        "image/jpeg" -> "jpg"
                        "image/png" -> "png"
                        else -> throw IllegalArgumentException()
                    }
                    val cols = arrayOf(OpenableColumns.SIZE)
                    val size = resolver.query(uri, cols, null, null, null)?.use {
                        if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null
                    }
                    if (size != null && (size <= 0 || size > 5 * 1024 * 1024)) {
                        result.reject("SIZE", "Choose a non-empty report up to 5 MB.")
                        return@Thread
                    }
                    result.resolve(Arguments.createMap().apply {
                        putString("uri", uri.toString())
                        putString("type", mime)
                        putString("name", "${java.util.UUID.randomUUID()}.$extension")
                    })
                } catch (error: Exception) {
                    result.reject("REPORT", "Choose a readable JPG, PNG or PDF file.")
                }
            }.start()
        }
    }

    init {
        context.addActivityEventListener(fileListener)
    }

    @ReactMethod
    fun pickReport(result: Promise) {
        main.post {
            val activity = context.currentActivity
            if (activity == null || pendingPick != null) {
                result.reject("BUSY", "Try selecting the report again.")
                return@post
            }
            pendingPick = result
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/jpeg", "image/png", "application/pdf"))
            }
            try {
                activity.startActivityForResult(intent, PICK_REPORT)
            } catch (error: Exception) {
                pendingPick = null
                result.reject("PICKER", "No document picker is available.")
            }
        }
    }

    private val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            if (location.hasAccuracy() && location.accuracy <= 200f) {
                finishLocation(location)
            }
        }
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
    }
    private val timeout = Runnable { finishLocation(null) }

    private fun finishLocation(location: Location?) {
        main.removeCallbacks(timeout)
        runCatching { locations?.removeUpdates(listener) }
        val result = pendingLocation ?: return
        pendingLocation = null
        if (location == null) {
            result.reject("LOCATION", "No precise fix. Turn on location, move near a window and retry.")
        } else {
            result.resolve(Arguments.createMap().apply {
                putDouble("latitude", location.latitude)
                putDouble("longitude", location.longitude)
                putDouble("accuracy", location.accuracy.toDouble())
            })
        }
    }

    @SuppressLint("MissingPermission")
    @ReactMethod
    fun locate(result: Promise) {
        main.post {
            if (pendingLocation != null) {
                result.reject("BUSY", "Already locating this device.")
                return@post
            }
            pendingLocation = result
            val started = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).map {
                provider -> runCatching {
                    if (locations?.isProviderEnabled(provider) == true) {
                        locations.requestLocationUpdates(provider, 1000L, 0f, listener, Looper.getMainLooper())
                        true
                    } else false
                }.getOrDefault(false)
            }
            if (started.any { it }) main.postDelayed(timeout, 25000) else finishLocation(null)
        }
    }

    @ReactMethod
    fun cancelLocation() {
        main.post { finishLocation(null) }
    }

    private fun enabled(): Boolean {
        val manager = notifications ?: return false
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL, "Blood requests", NotificationManager.IMPORTANCE_HIGH)
            channel.enableVibration(true)
            manager.createNotificationChannel(channel)
            if (manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE) return false
        }
        return manager.areNotificationsEnabled()
    }

    @ReactMethod
    fun notificationsEnabled(result: Promise) {
        result.resolve(enabled())
    }

    @SuppressLint("MissingPermission")
    @ReactMethod
    fun notifyRequest(id: String, donor: Boolean) {
        if (!enabled()) return
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val open = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.lifelink_notification)
            .setContentTitle(if (donor) "Emergency blood request" else "Blood request updated")
            .setContentText("Open LIFELINK to review.")
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setTimeoutAfter(10 * 60 * 1000L)
            .build()
        runCatching { notifications?.notify(id, 1, notification) }
    }

    @ReactMethod
    fun chime() {
        main.post {
            runCatching {
                val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val tone = RingtoneManager.getRingtone(context, uri) ?: return@post
                tone.audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build()
                tone.play()
                main.postDelayed({ tone.stop() }, 3500L)
            }
        }
    }

    @ReactMethod
    fun clearAlert(id: String) {
        notifications?.cancel(id, 1)
    }

    @ReactMethod
    fun clearAll() {
        notifications?.cancelAll()
    }

    override fun invalidate() {
        context.removeActivityEventListener(fileListener)
        cancelLocation()
        super.invalidate()
    }
}
