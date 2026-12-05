package com.bad.yap.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.io.File
import java.util.concurrent.Executors

class MediaPlaybackService : Service() {
  private lateinit var mediaSession: MediaSession
  private var currentTitle: String = "YAP"
  private var currentArtist: String = ""
  private var currentAlbum: String = ""
  private var isPlaying: Boolean = false
  private var positionMs: Long = 0L
  private var durationMs: Long = 0L
  private var currentCoverPath: String = ""
  private var cachedCoverPath: String = ""
  private var cachedCoverBitmap: Bitmap? = null

  private val mainHandler = Handler(Looper.getMainLooper())
  private val coverExecutor = Executors.newSingleThreadExecutor()

  companion object {
    const val CHANNEL_ID = "yap_media_playback"
    const val NOTIFICATION_ID = 7001

    const val ACTION_UPDATE = "com.bad.yap.mobile.ACTION_UPDATE"
    const val ACTION_PREV = "com.bad.yap.mobile.ACTION_PREV"
    const val ACTION_PLAY_PAUSE = "com.bad.yap.mobile.ACTION_PLAY_PAUSE"
    const val ACTION_NEXT = "com.bad.yap.mobile.ACTION_NEXT"

    const val EXTRA_TITLE = "title"
    const val EXTRA_ARTIST = "artist"
    const val EXTRA_ALBUM = "album"
    const val EXTRA_PLAYING = "playing"
    const val EXTRA_POSITION = "position"
    const val EXTRA_DURATION = "duration"
    const val EXTRA_COVER_PATH = "coverPath"
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannel()

    mediaSession = MediaSession(this, "YAPMediaSession").apply {
      setCallback(object : MediaSession.Callback() {
        override fun onPlay() {
          MainActivity.dispatchMediaAction("play", 0L)
        }

        override fun onPause() {
          MainActivity.dispatchMediaAction("pause", 0L)
        }

        override fun onSkipToNext() {
          MainActivity.dispatchMediaAction("next", 0L)
        }

        override fun onSkipToPrevious() {
          MainActivity.dispatchMediaAction("previous", 0L)
        }

        override fun onSeekTo(pos: Long) {
          MainActivity.dispatchMediaAction("seek", pos)
        }

        override fun onStop() {
          MainActivity.dispatchMediaAction("pause", 0L)
        }
      })
      isActive = true
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_PREV -> {
        MainActivity.dispatchMediaAction("previous", 0L)
      }
      ACTION_PLAY_PAUSE -> {
        MainActivity.dispatchMediaAction(if (isPlaying) "pause" else "play", 0L)
      }
      ACTION_NEXT -> {
        MainActivity.dispatchMediaAction("next", 0L)
      }
      ACTION_UPDATE -> {
        currentTitle = intent.getStringExtra(EXTRA_TITLE) ?: currentTitle
        currentArtist = intent.getStringExtra(EXTRA_ARTIST) ?: ""
        currentAlbum = intent.getStringExtra(EXTRA_ALBUM) ?: ""
        isPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false)
        positionMs = intent.getLongExtra(EXTRA_POSITION, 0L)
        durationMs = intent.getLongExtra(EXTRA_DURATION, 0L)
        val nextCoverPath = intent.getStringExtra(EXTRA_COVER_PATH) ?: ""
        if (nextCoverPath != currentCoverPath) {
          currentCoverPath = nextCoverPath
          if (nextCoverPath.isEmpty()) {
            cachedCoverPath = ""
            cachedCoverBitmap = null
          } else {
            loadCoverAsync(nextCoverPath)
          }
        }
        updateMediaSessionAndNotification()
      }
    }
    return START_STICKY
  }

  private fun loadCoverAsync(coverPath: String) {
    coverExecutor.execute {
      val bitmap = try {
        val file = File(coverPath)
        if (file.isFile) BitmapFactory.decodeFile(file.absolutePath) else null
      } catch (_: Exception) {
        null
      }
      mainHandler.post {
        if (currentCoverPath == coverPath) {
          cachedCoverPath = coverPath
          cachedCoverBitmap = bitmap
          updateMediaSessionAndNotification()
        }
      }
    }
  }

  private fun updateMediaSessionAndNotification() {
    val activeCover = if (cachedCoverPath == currentCoverPath) cachedCoverBitmap else null
    val metadataBuilder = MediaMetadata.Builder()
      .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
      .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
      .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
      .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
    if (activeCover != null) {
      metadataBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, activeCover)
      metadataBuilder.putBitmap(MediaMetadata.METADATA_KEY_ART, activeCover)
      metadataBuilder.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, activeCover)
    }
    mediaSession.setMetadata(metadataBuilder.build())

    val actions = PlaybackState.ACTION_PLAY or
      PlaybackState.ACTION_PAUSE or
      PlaybackState.ACTION_PLAY_PAUSE or
      PlaybackState.ACTION_SKIP_TO_NEXT or
      PlaybackState.ACTION_SKIP_TO_PREVIOUS or
      PlaybackState.ACTION_SEEK_TO

    val state = PlaybackState.Builder()
      .setActions(actions)
      .setState(
        if (isPlaying) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
        positionMs,
        if (isPlaying) 1.0f else 0.0f
      )
      .build()
    mediaSession.setPlaybackState(state)

    val notification = buildNotification(activeCover)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun buildNotification(coverBitmap: Bitmap?): Notification {
    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val contentPi = PendingIntent.getActivity(
      this,
      0,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val prevPi = servicePendingIntent(ACTION_PREV, 1)
    val playPausePi = servicePendingIntent(ACTION_PLAY_PAUSE, 2)
    val nextPi = servicePendingIntent(ACTION_NEXT, 3)

    val prevAction = Notification.Action.Builder(
      Icon.createWithResource(this, android.R.drawable.ic_media_previous),
      "Предыдущий",
      prevPi
    ).build()

    val playPauseAction = Notification.Action.Builder(
      Icon.createWithResource(
        this,
        if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
      ),
      if (isPlaying) "Пауза" else "Воспроизвести",
      playPausePi
    ).build()

    val nextAction = Notification.Action.Builder(
      Icon.createWithResource(this, android.R.drawable.ic_media_next),
      "Следующий",
      nextPi
    ).build()

    val mediaStyle = Notification.MediaStyle()
      .setMediaSession(mediaSession.sessionToken)
      .setShowActionsInCompactView(0, 1, 2)

    val builder = Notification.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_yap_note)
      .setContentTitle(currentTitle)
      .setContentText(currentArtist.ifEmpty { currentAlbum })
      .setContentIntent(contentPi)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(isPlaying)
      .addAction(prevAction)
      .addAction(playPauseAction)
      .addAction(nextAction)
      .setStyle(mediaStyle)

    if (coverBitmap != null) {
      builder.setLargeIcon(coverBitmap)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      builder.setColorized(true)
    }

    return builder.build()
  }

  private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent {
    val intent = Intent(this, MediaPlaybackService::class.java).apply {
      this.action = action
    }
    return PendingIntent.getService(
      this,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Воспроизведение музыки",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Управление плеером YAP в шторке и на экране блокировки"
        setShowBadge(false)
      }
      val nm = getSystemService(NotificationManager::class.java)
      nm.createNotificationChannel(channel)
    }
  }

  override fun onDestroy() {
    coverExecutor.shutdownNow()
    mediaSession.isActive = false
    mediaSession.release()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
