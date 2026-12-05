package app.twodate.widget

import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream

/**
 * RN-мост: JS вызывает RomanticWidget.updatePhoto(base64), мы пишем JPEG в
 * filesDir и просим виджет перерисоваться. Расшифровка происходит в JS —
 * сюда приходит уже открытое изображение, ключей здесь нет.
 */
class WidgetModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {

    override fun getName() = "RomanticWidget"

    @ReactMethod
    fun updatePhoto(base64Jpeg: String, promise: Promise) {
        try {
            val bytes = Base64.decode(base64Jpeg, Base64.DEFAULT)
            val file = File(ctx.filesDir, RomanticWidgetProvider.CACHE_FILE)
            FileOutputStream(file).use { it.write(bytes) }
            RomanticWidgetProvider.refreshAll(ctx)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WIDGET_UPDATE_FAILED", e)
        }
    }
}
