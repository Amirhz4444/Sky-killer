package com.example.game

import android.content.Context

class ScoreRepository(context: Context) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getBestScore(): Int = prefs.getInt(KEY_BEST_SCORE, 0)

    fun saveBestScoreIfHigher(score: Int): Boolean {
        val current = getBestScore()
        if (score > current) {
            prefs.edit().putInt(KEY_BEST_SCORE, score).apply()
            return true
        }
        return false
    }

    fun isMuted(): Boolean = prefs.getBoolean(KEY_MUTED, false)

    fun setMuted(muted: Boolean) {
        prefs.edit().putBoolean(KEY_MUTED, muted).apply()
    }

    fun getSavedJet(): JetClass {
        val raw = prefs.getString(KEY_JET, JetClass.FALCON.id)
        return JetClass.entries.find { it.id == raw } ?: JetClass.FALCON
    }

    fun saveJet(jet: JetClass) {
        prefs.edit().putString(KEY_JET, jet.id).apply()
    }

    fun getSavedArena(): ArenaTheme {
        val raw = prefs.getString(KEY_ARENA, ArenaTheme.CANYON.id)
        return ArenaTheme.entries.find { it.id == raw } ?: ArenaTheme.CANYON
    }

    fun saveArena(arena: ArenaTheme) {
        prefs.edit().putString(KEY_ARENA, arena.id).apply()
    }

    companion object {
        private const val PREFS_NAME = "aseman_navard_prefs"
        private const val KEY_BEST_SCORE = "best_score"
        private const val KEY_MUTED = "muted"
        private const val KEY_JET = "selected_jet"
        private const val KEY_ARENA = "selected_arena"
    }
}
