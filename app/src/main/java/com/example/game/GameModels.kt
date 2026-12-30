package com.example.game

enum class GamePhase {
    MENU,
    PLAYING,
    PAUSED,
    GAME_OVER,
}

enum class JetClass(val id: String) {
    FALCON("falcon"),
    THUNDER("thunder"),
    PHANTOM("phantom"),
}

enum class ArenaTheme(val id: String) {
    CANYON("canyon"),
    NIGHT("night"),
}

data class RadarBlip(
    val x: Float,
    val z: Float,
    val isBoss: Boolean = false,
)

data class HudTelemetry(
    val score: Int = 0,
    val wave: Int = 1,
    val kills: Int = 0,
    val combo: Int = 1,
    val hull: Int = 100,
    val maxHull: Int = 100,
    val shield: Int = 60,
    val maxShield: Int = 60,
    val missiles: Int = 4,
    val maxMissiles: Int = 4,
    val missileProgress: Float = 1f,
    val boost: Int = 100,
    val rollProgress: Float = 1f,
    val speedKmh: Int = 980,
    val altitudeM: Int = 780,
    val locked: Boolean = false,
    val bossActive: Boolean = false,
    val bossHpRatio: Float = 0f,
    val autoFire: Boolean = true,
    val muted: Boolean = false,
    val radarBlips: List<RadarBlip> = emptyList(),
)

data class WaveBannerState(
    val wave: Int,
    val isBoss: Boolean,
)

data class GameUiState(
    val phase: GamePhase = GamePhase.MENU,
    val selectedJet: JetClass = JetClass.FALCON,
    val selectedArena: ArenaTheme = ArenaTheme.CANYON,
    val telemetry: HudTelemetry = HudTelemetry(),
    val bestScore: Int = 0,
    val isNewRecord: Boolean = false,
    val waveBanner: WaveBannerState? = null,
    val muted: Boolean = false,
    val autoFire: Boolean = true,
)

sealed interface WebCommand {
    data class Start(val jetClass: JetClass, val arena: ArenaTheme) : WebCommand
    data object Pause : WebCommand
    data object Resume : WebCommand
    data object ReturnMenu : WebCommand
    data class SelectJet(val jetClass: JetClass) : WebCommand
    data class SelectArena(val arena: ArenaTheme) : WebCommand
    data class Input(val x: Float, val y: Float) : WebCommand
    data class Boost(val active: Boolean) : WebCommand
    data class ManualFire(val active: Boolean) : WebCommand
    data class AutoFire(val enabled: Boolean) : WebCommand
    data class Muted(val muted: Boolean) : WebCommand
    data object FireMissile : WebCommand
    data object BarrelRoll : WebCommand
    data class AppActive(val active: Boolean) : WebCommand
}
