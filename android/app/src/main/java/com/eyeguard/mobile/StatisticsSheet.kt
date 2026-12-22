package com.eyeguard.mobile

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

private enum class MetricType(val label: String) {
    TRACKED("Tracked time"), BLINKS("Blinks"), RATE("Blink rate"),
    DISTANCE("Avg. distance"), CLOSE("Below limit");

    fun value(stats: DailyStats): Double? = when (this) {
        TRACKED -> stats.trackedMs.toDouble().takeIf { it > 0 }
        BLINKS -> stats.blinks.toDouble().takeIf { stats.trackedMs > 0 || stats.blinks > 0 }
        RATE -> stats.blinkRate
        DISTANCE -> stats.averageCm
        CLOSE -> stats.closeMs.toDouble().takeIf { stats.distanceMs > 0 }
    }

    fun display(stats: DailyStats): String {
        val value = value(stats) ?: return "—"
        return when (this) {
            BLINKS -> value.toInt().toString()
            RATE -> String.format(Locale.getDefault(), "%.1f/min", value)
            DISTANCE -> "≈ ${value.roundToInt()} cm"
            TRACKED, CLOSE -> duration(value.toLong())
        }
    }
}

private fun duration(ms: Long): String {
    val seconds = ms / 1000
    return when {
        ms == 0L -> "0s"
        seconds == 0L -> "<1s"
        seconds < 60 -> "${seconds}s"
        seconds < 3600 -> "${seconds / 60}m ${seconds % 60}s"
        else -> "${seconds / 3600}h ${seconds / 60 % 60}m"
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StatisticsSheet(dismiss: () -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val view by StatsStore.view.collectAsStateWithLifecycle()
    var today by remember { mutableStateOf(LocalDate.now()) }
    LaunchedEffect(owner, context) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            StatsStore.refresh(context)
            while (true) {
                val day = LocalDate.now()
                if (day != today) {
                    today = day
                    StatsStore.refresh(context)
                }
                delay(1_000)
            }
        }
    }
    val week = weekEnding(today, view.days)
    var metric by rememberSaveable { mutableStateOf(MetricType.TRACKED) }
    var offset by rememberSaveable { mutableIntStateOf(0) }
    val selectedDay = if (offset == -1) null else today.minusDays(offset.toLong())
    val summary = selectedDay?.let { week.getValue(it) } ?: week.values.fold(DailyStats(), DailyStats::plus)
    val shortDate = remember { DateTimeFormatter.ofPattern("d MMM") }

    ModalBottomSheet(onDismissRequest = dismiss, containerColor = cream,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.widthIn(max = 540.dp).fillMaxWidth().align(Alignment.CenterHorizontally)
            .verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Statistics", color = ink, fontSize = 25.sp, fontWeight = FontWeight.Bold)
                    Text("${today.minusDays(6).format(shortDate)} – ${today.format(shortDate)}",
                        color = muted, fontSize = 14.sp)
                }
                TextButton(onClick = dismiss) { Text("Done") }
            }
            Spacer(Modifier.height(16.dp))
            WeekChart(week, metric, selectedDay) { offset = (today.toEpochDay() - it.toEpochDay()).toInt() }
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(when (selectedDay) {
                    null -> "Last 7 days"
                    today -> "Today"
                    else -> selectedDay.format(DateTimeFormatter.ofPattern("EEE, d MMM"))
                }, Modifier.weight(1f), color = ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold)
                TextButton(onClick = { offset = if (selectedDay == null) 0 else -1 }) {
                    Text(if (selectedDay == null) "Show today" else "Show full week")
                }
            }
            Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(20.dp))
                .padding(6.dp).selectableGroup()) {
                for (item in MetricType.entries) {
                    val active = item == metric
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
                        .background(if (active) Color(0xFFDDEEE5) else Color.Transparent)
                        .selectable(active, role = Role.RadioButton) { metric = item }
                        .heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Text(item.label, Modifier.weight(1f), color = if (active) pine else muted, fontSize = 15.sp)
                        Text(item.display(summary), color = ink, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            val hint = when {
                view.storageError -> "Some statistics could not be loaded or saved. Check your phone’s storage."
                week.values.none { it.trackedMs > 0 } -> "Start monitoring to see your first results here."
                summary.trackedMs == 0L -> "No tracking on this day. Tap another day to see its results."
                metric == MetricType.RATE -> "Rate uses total blinks per tracked minute. It appears after one tracked minute."
                summary.distanceMs == 0L && (metric == MetricType.CLOSE || metric == MetricType.DISTANCE) ->
                    "No distance readings for this period."
                metric == MetricType.CLOSE -> "Time below your chosen distance limit, even when reminders are off."
                metric == MetricType.DISTANCE -> "Estimated from ${duration(summary.distanceMs)} of fresh distance readings."
                else -> "Tap a day to see its details or a row to change the chart."
            }
            Text(hint, Modifier.padding(top = 12.dp), color = muted, fontSize = 13.sp, lineHeight = 18.sp)
            Text("Daily totals stay on this phone.", Modifier.padding(top = 6.dp), color = muted, fontSize = 13.sp)
        }
    }
}

@Composable
private fun WeekChart(
    week: Map<LocalDate, DailyStats>, metric: MetricType, selectedDay: LocalDate?, choose: (LocalDate) -> Unit,
) {
    val peak = week.values.mapNotNull(metric::value).maxOrNull()?.coerceAtLeast(1.0) ?: 1.0
    val label = remember { DateTimeFormatter.ofPattern("EEEEE") }
    val spokenDate = remember { DateTimeFormatter.ofPattern("EEEE, d MMMM") }
    Column(Modifier.fillMaxWidth().background(ink, RoundedCornerShape(24.dp)).padding(14.dp)) {
        Text(metric.label, Modifier.padding(start = 4.dp), color = Color.White, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(12.dp))
        Row(Modifier.fillMaxWidth().selectableGroup()) {
            for ((date, stats) in week) {
                val active = selectedDay == date
                val value = metric.value(stats)
                val accent = if (active) Color(0xFFCCEF9F) else Color(0xFF8BCEB9)
                Column(Modifier.weight(1f).clip(RoundedCornerShape(12.dp))
                    .background(if (active) Color.White.copy(alpha = .10f) else Color.Transparent)
                    .selectable(active, role = Role.Button) { choose(date) }
                    .clearAndSetSemantics {
                        contentDescription = "${date.format(spokenDate)}, ${metric.label}, " +
                            if (value == null) "no data" else metric.display(stats)
                        selected = active
                    }.padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.height(86.dp).width(16.dp).background(Color.White.copy(alpha = .08f),
                        RoundedCornerShape(8.dp)), contentAlignment = Alignment.BottomCenter) {
                        if (value != null) Box(Modifier.fillMaxWidth()
                            .height((86f * (value / peak).toFloat()).coerceAtLeast(3f).dp)
                            .background(accent, RoundedCornerShape(8.dp)))
                    }
                    Spacer(Modifier.height(7.dp))
                    Text(date.format(label), color = Color(0xFFBBD6CE), fontSize = 12.sp)
                    Text(date.dayOfMonth.toString(), color = if (active) accent else Color.White,
                        fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                }
            }
        }
    }
}
