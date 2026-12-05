package app.twodate.widget

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

/**
 * Периодический воркер: перерисовывает виджет (раз в ~30 минут).
 * Здесь можно реализовать ротацию (случайное фото): RN-слой заранее кэширует
 * несколько превью, а воркер выбирает случайный файл. В MVP просто обновляем
 * текущий кэш.
 */
class WidgetUpdateWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result {
        RomanticWidgetProvider.refreshAll(applicationContext)
        return Result.success()
    }
}
