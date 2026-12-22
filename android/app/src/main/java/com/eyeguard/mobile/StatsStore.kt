package com.eyeguard.mobile

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

private class StatsDatabase(context: Context) : SQLiteOpenHelper(context, "daily-stats.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE daily (
            day INTEGER PRIMARY KEY,
            blinks INTEGER NOT NULL DEFAULT 0,
            tracked_ms INTEGER NOT NULL DEFAULT 0,
            distance_ms INTEGER NOT NULL DEFAULT 0,
            cm_ms REAL NOT NULL DEFAULT 0,
            close_ms INTEGER NOT NULL DEFAULT 0
        )""")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        error("Missing statistics migration from $oldVersion to $newVersion")
    }

    fun append(deltas: Map<LocalDate, DailyStats>, today: LocalDate) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            for ((day, d) in deltas) {
                db.execSQL("INSERT OR IGNORE INTO daily(day) VALUES (?)", arrayOf(day.toEpochDay()))
                db.execSQL("""UPDATE daily SET blinks = blinks + ?, tracked_ms = tracked_ms + ?,
                    distance_ms = distance_ms + ?, cm_ms = cm_ms + ?, close_ms = close_ms + ?
                    WHERE day = ?""", arrayOf<Any>(d.blinks, d.trackedMs, d.distanceMs, d.cmMs,
                    d.closeMs, day.toEpochDay()))
            }
            db.delete("daily", "day < ?", arrayOf(today.minusDays(6).toEpochDay().toString()))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun read(today: LocalDate): Map<LocalDate, DailyStats> {
        val days = mutableMapOf<LocalDate, DailyStats>()
        readableDatabase.rawQuery("""SELECT day, blinks, tracked_ms, distance_ms, cm_ms, close_ms
            FROM daily WHERE day BETWEEN ? AND ?""",
            arrayOf(today.minusDays(6).toEpochDay().toString(), today.toEpochDay().toString())
        ).use { rows ->
            while (rows.moveToNext()) {
                days[LocalDate.ofEpochDay(rows.getLong(0))] = DailyStats(
                    rows.getInt(1), rows.getLong(2), rows.getLong(3), rows.getDouble(4), rows.getLong(5))
            }
        }
        return days
    }
}

internal data class StatsView(
    val days: Map<LocalDate, DailyStats> = emptyMap(),
    val storageError: Boolean = false,
)

// A single writer orders the final flush of one session and the start of the next.
// Neither the camera worker nor the Compose thread waits for disk I/O.
internal object StatsStore {
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private var database: StatsDatabase? = null
    private val pending = mutableMapOf<LocalDate, DailyStats>()
    private var scheduled: ScheduledFuture<*>? = null
    private val state = MutableStateFlow(StatsView())
    val view = state.asStateFlow()
    private var saved: Map<LocalDate, DailyStats>? = null
    private var readFailed = false
    private var writeFailed = false

    private fun db(app: Context) = database ?: StatsDatabase(app).also { database = it }

    fun refresh(context: Context) {
        val app = context.applicationContext
        worker.execute {
            try {
                saved = db(app).read(LocalDate.now())
                readFailed = false
            } catch (e: RuntimeException) {
                Log.w("EyeGuard", "Cannot load daily statistics", e)
                readFailed = true
            }
            publish()
        }
    }

    fun record(context: Context, batch: Map<LocalDate, DailyStats>?, finish: Boolean = false) {
        val app = context.applicationContext
        worker.execute {
            batch?.forEach { (day, delta) -> pending[day] = (pending[day] ?: DailyStats()) + delta }
            if (finish) {
                scheduled?.cancel(false)
                flush(app)
            } else {
                if (scheduled == null) scheduled = worker.schedule({ flush(app) }, 15, TimeUnit.SECONDS)
                publish()
            }
        }
    }

    private fun combined(): Map<LocalDate, DailyStats> {
        val result = saved.orEmpty().toMutableMap()
        for ((day, delta) in pending) result[day] = (result[day] ?: DailyStats()) + delta
        return result
    }

    private fun publish() {
        if (saved != null || readFailed) state.value = StatsView(combined(), readFailed || writeFailed)
    }

    private fun flush(app: Context) {
        scheduled = null
        if (pending.isEmpty()) return
        val today = LocalDate.now()
        try {
            db(app).append(pending, today)
            if (saved != null) saved = combined().filterKeys { it >= today.minusDays(6) }
            pending.clear()
            writeFailed = false
        } catch (e: RuntimeException) {
            // Retain uncommitted deltas for the next attempt. Monitoring continues.
            Log.w("EyeGuard", "Cannot save daily statistics", e)
            writeFailed = true
        }
        publish()
    }
}
