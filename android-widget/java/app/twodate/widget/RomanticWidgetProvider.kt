package app.twodate.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.widget.RemoteViews
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import app.twodate.R
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Виджет домашнего экрана: показывает последнее/случайное фото пары.
 * Фото берётся из локального кэша (filesDir/widget_photo.jpg), который пишет
 * нативный модуль WidgetModule из RN после расшифровки. Ключей шифрования у
 * виджета нет — он работает только с уже расшифрованным превью (офлайн-кэш).
 */
class RomanticWidgetProvider : AppWidgetProvider() {

    companion object {
        const val CACHE_FILE = "widget_photo.jpg"
        private const val WORK_NAME = "romantic_widget_refresh"

        /** Перерисовать все экземпляры виджета. */
        fun refreshAll(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(
                android.content.ComponentName(context, RomanticWidgetProvider::class.java)
            )
            for (id in ids) updateWidget(context, mgr, id)
        }

        private fun updateWidget(context: Context, mgr: AppWidgetManager, id: Int) {
            val views = RemoteViews(context.packageName, R.layout.romantic_widget)

            val file = File(context.filesDir, CACHE_FILE)
            if (file.exists()) {
                val bmp = BitmapFactory.decodeFile(file.absolutePath)
                if (bmp != null) views.setImageViewBitmap(R.id.widget_image, bmp)
            }

            // Тап по виджету открывает приложение на экране альбома (deep link).
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("twodate://album"))
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            val pi = PendingIntent.getActivity(context, 0, intent, flags)
            views.setOnClickPendingIntent(R.id.widget_root, pi)

            mgr.updateAppWidget(id, views)
        }
    }

    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) updateWidget(context, mgr, id)
    }

    override fun onEnabled(context: Context) {
        // Периодическое обновление каждые 30 минут (минимум WorkManager — 15 мин).
        val work = PeriodicWorkRequestBuilder<WidgetUpdateWorker>(30, TimeUnit.MINUTES).build()
        WorkManager.getInstance(context)
            .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, work)
    }

    override fun onDisabled(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
    }
}
