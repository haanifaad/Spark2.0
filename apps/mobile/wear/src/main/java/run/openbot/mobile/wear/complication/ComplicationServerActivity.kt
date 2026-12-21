package com.zohinx.spark.mobile.wear.complication

import android.app.Activity
import android.content.ComponentName
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.SurfaceTransformation
import androidx.wear.compose.material3.Text
import androidx.wear.compose.material3.lazy.TransformationSpec
import androidx.wear.compose.material3.lazy.transformedHeight
import androidx.wear.compose.foundation.lazy.TransformingLazyColumnItemScope
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import com.zohinx.spark.mobile.wear.R
import com.zohinx.spark.mobile.wear.core.TextKey
import com.zohinx.spark.mobile.wear.core.WatchText
import com.zohinx.spark.mobile.wear.data.ComplicationData
import com.zohinx.spark.mobile.wear.data.WidgetSource
import com.zohinx.spark.mobile.wear.surface.SurfaceServers
import com.zohinx.spark.mobile.wear.ui.OpenBotTheme
import com.zohinx.spark.mobile.wear.ui.SectionHeader
import com.zohinx.spark.mobile.wear.ui.WatchIcon
import com.zohinx.spark.mobile.wear.ui.WatchScreen
import com.zohinx.spark.mobile.wear.ui.WatchTones
import com.zohinx.spark.mobile.wear.ui.tonalColors

class ComplicationServerActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val instance = intent.getIntExtra(ComplicationDataSourceService.EXTRA_CONFIG_COMPLICATION_ID, NO_INSTANCE)
    val servers = SurfaceServers.servers
    if (instance == NO_INSTANCE || servers.size < 2) {
      setResult(Activity.RESULT_OK)
      finish()
      return
    }
    val text = WatchText(WidgetSource.snapshot()?.text.orEmpty())
    val chosen = SurfaceServers.complicationServer(instance)
    val appServer = ComplicationData.load().server
    setContent {
      OpenBotTheme {
        AppScaffold {
          WatchScreen { spec ->
            item { SectionHeader(spec, text(TextKey.SERVERS)) }
            item(key = FOLLOW_KEY) { ServerRow(spec, BRAND, appServer, chosen == null) { choose(instance, null) } }
            servers.forEach { server ->
              item(key = server.id) { ServerRow(spec, server.name, null, chosen == server.id) { choose(instance, server.id) } }
            }
          }
        }
      }
    }
  }

  private fun choose(instance: Int, serverId: String?) {
    SurfaceServers.chooseComplicationServer(instance, serverId)
    runCatching {
      ComplicationDataSourceUpdateRequester.create(this, ComponentName(this, OpenBotComplicationService::class.java))
        .requestUpdate(instance)
    }
    setResult(Activity.RESULT_OK)
    finish()
  }

  private companion object {
    const val NO_INSTANCE = -1
    const val FOLLOW_KEY = "follow"
    const val BRAND = "OpenBot"
  }
}

@Composable
private fun TransformingLazyColumnItemScope.ServerRow(
  spec: TransformationSpec,
  title: String,
  detail: String?,
  selected: Boolean,
  onClick: () -> Unit,
) {
  Button(
    onClick = onClick,
    modifier = Modifier.fillMaxWidth().transformedHeight(this, spec),
    colors = tonalColors(),
    transformation = SurfaceTransformation(spec),
    secondaryLabel = detail?.let { { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
    label = {
      Text(title, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
      if (selected) WatchIcon(R.drawable.ui_check, tint = WatchTones.Blue)
    },
  )
}
