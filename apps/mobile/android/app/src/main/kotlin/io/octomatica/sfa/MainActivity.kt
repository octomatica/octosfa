package io.octomatica.sfa

import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // A file of the messenger, downloaded into the app's own folder, opens in the phone's
        // app for its type by a content link with a read grant: no copy in Downloads
        // (ADR-0114 p. 3). lib/device/file_opener.dart is the other end.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "io.octomatica.sfa/files")
            .setMethodCallHandler { call, result ->
                if (call.method != "open") {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                val path = call.argument<String>("path")
                val type = call.argument<String>("type")
                if (path == null || type == null) {
                    result.success(false)
                    return@setMethodCallHandler
                }
                result.success(open(File(path), type))
            }
    }

    private fun open(file: File, type: String): Boolean = try {
        val uri = FileProvider.getUriForFile(this, "$packageName.chatfiles", file)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, type)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        startActivity(intent)
        true
    } catch (e: ActivityNotFoundException) {
        false
    } catch (e: IllegalArgumentException) {
        // Outside the folder the provider shares.
        false
    }
}
