package com.example.game

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject

class GameViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = ScoreRepository(application)

    private val _uiState = MutableStateFlow(
        GameUiState(
            selectedJet = repository.getSavedJet(),
            selectedArena = repository.getSavedArena(),
            bestScore = repository.getBestScore(),
            muted = repository.isMuted(),
        )
    )
    val uiState: StateFlow<GameUiState> = _uiState.asStateFlow()

    private val _commands = MutableSharedFlow<WebCommand>(extraBufferCapacity = 64)
    val commands: SharedFlow<WebCommand> = _commands.asSharedFlow()

    private var bannerJob: Job? = null

    fun onWebReady() {
        val s = _uiState.value
        _commands.tryEmit(WebCommand.Muted(s.muted))
        _commands.tryEmit(WebCommand.SelectJet(s.selectedJet))
        _commands.tryEmit(WebCommand.SelectArena(s.selectedArena))
        _commands.tryEmit(WebCommand.AutoFire(s.autoFire))
    }

    fun selectJet(jetClass: JetClass) {
        repository.saveJet(jetClass)
        _uiState.update { it.copy(selectedJet = jetClass) }
        _commands.tryEmit(WebCommand.SelectJet(jetClass))
    }

    fun selectArena(arena: ArenaTheme) {
        repository.saveArena(arena)
        _uiState.update { it.copy(selectedArena = arena) }
        _commands.tryEmit(WebCommand.SelectArena(arena))
    }

    fun startGame() {
        val s = _uiState.value
        _uiState.update {
            it.copy(
                phase = GamePhase.PLAYING,
                isNewRecord = false,
                telemetry = HudTelemetry(
                    autoFire = s.autoFire,
                    muted = s.muted,
                ),
            )
        }
        _commands.tryEmit(WebCommand.Start(s.selectedJet, s.selectedArena))
    }

    fun pauseGame() {
        if (_uiState.value.phase == GamePhase.PLAYING) {
            _uiState.update { it.copy(phase = GamePhase.PAUSED) }
            _commands.tryEmit(WebCommand.Pause)
        }
    }

    fun resumeGame() {
        if (_uiState.value.phase == GamePhase.PAUSED) {
            _uiState.update { it.copy(phase = GamePhase.PLAYING) }
            _commands.tryEmit(WebCommand.Resume)
        }
    }

    fun returnToMenu() {
        bannerJob?.cancel()
        _uiState.update {
            it.copy(
                phase = GamePhase.MENU,
                waveBanner = null,
                isNewRecord = false,
            )
        }
        _commands.tryEmit(WebCommand.ReturnMenu)
    }

    fun toggleMute() {
        val next = !_uiState.value.muted
        repository.setMuted(next)
        _uiState.update { it.copy(muted = next) }
        _commands.tryEmit(WebCommand.Muted(next))
    }

    fun toggleAutoFire() {
        val next = !_uiState.value.autoFire
        _uiState.update { it.copy(autoFire = next) }
        _commands.tryEmit(WebCommand.AutoFire(next))
    }

    fun setJoystickInput(x: Float, y: Float) {
        _commands.tryEmit(WebCommand.Input(x, y))
    }

    fun setBoost(active: Boolean) {
        _commands.tryEmit(WebCommand.Boost(active))
    }

    fun fireMissile() {
        _commands.tryEmit(WebCommand.FireMissile)
    }

    fun triggerBarrelRoll() {
        _commands.tryEmit(WebCommand.BarrelRoll)
    }

    fun setAppActive(active: Boolean) {
        _commands.tryEmit(WebCommand.AppActive(active))
    }

    fun onHudJson(rawJson: String) {
        try {
            val obj = JSONObject(rawJson)
            val phase = when (obj.optString("phase", "menu")) {
                "playing" -> GamePhase.PLAYING
                "paused" -> GamePhase.PAUSED
                "gameover" -> GamePhase.GAME_OVER
                else -> GamePhase.MENU
            }
            val score = obj.optInt("score", 0)
            val blips = buildList {
                val arr = obj.optJSONArray("radar")
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val b = arr.optJSONObject(i) ?: continue
                        add(
                            RadarBlip(
                                x = b.optDouble("x", 0.0).toFloat().coerceIn(-1f, 1f),
                                z = b.optDouble("z", 0.0).toFloat().coerceIn(-1f, 1f),
                                isBoss = b.optInt("b", 0) == 1,
                            )
                        )
                    }
                }
            }
            val telemetry = HudTelemetry(
                score = score,
                wave = obj.optInt("wave", 1),
                kills = obj.optInt("kills", 0),
                combo = obj.optInt("combo", 1),
                hull = obj.optInt("hull", 100),
                maxHull = obj.optInt("maxHull", 100).coerceAtLeast(1),
                shield = obj.optInt("shield", 60),
                maxShield = obj.optInt("maxShield", 60).coerceAtLeast(1),
                missiles = obj.optInt("missiles", 0),
                maxMissiles = obj.optInt("maxMissiles", 4).coerceAtLeast(1),
                missileProgress = obj.optDouble("missileProgress", 1.0).toFloat().coerceIn(0f, 1f),
                boost = obj.optInt("boost", 100).coerceIn(0, 100),
                rollProgress = obj.optDouble("rollProgress", 1.0).toFloat().coerceIn(0f, 1f),
                speedKmh = obj.optInt("speedKmh", 980),
                altitudeM = obj.optInt("altitudeM", 780),
                locked = obj.optBoolean("locked", false),
                bossActive = obj.optBoolean("bossActive", false),
                bossHpRatio = obj.optDouble("bossHpRatio", 0.0).toFloat().coerceIn(0f, 1f),
                autoFire = obj.optBoolean("autoFire", _uiState.value.autoFire),
                muted = obj.optBoolean("muted", _uiState.value.muted),
                radarBlips = blips,
            )
            _uiState.update { state ->
                state.copy(
                    phase = phase,
                    telemetry = telemetry,
                    autoFire = telemetry.autoFire,
                    muted = telemetry.muted,
                )
            }
        } catch (_: Exception) {
            // Ignore malformed bridge packet
        }
    }

    fun onGameEvent(type: String, value: String) {
        when (type) {
            "wave" -> {
                val waveNum = value.toIntOrNull() ?: _uiState.value.telemetry.wave
                showBanner(waveNum, isBoss = false)
            }
            "boss" -> {
                val waveNum = value.toIntOrNull() ?: _uiState.value.telemetry.wave
                showBanner(waveNum, isBoss = true)
            }
            "gameover" -> {
                val finalScore = value.toIntOrNull() ?: _uiState.value.telemetry.score
                val isNew = repository.saveBestScoreIfHigher(finalScore)
                _uiState.update {
                    it.copy(
                        phase = GamePhase.GAME_OVER,
                        bestScore = repository.getBestScore(),
                        isNewRecord = isNew,
                        waveBanner = null,
                    )
                }
            }
        }
    }

    private fun showBanner(wave: Int, isBoss: Boolean) {
        bannerJob?.cancel()
        _uiState.update { it.copy(waveBanner = WaveBannerState(wave, isBoss)) }
        bannerJob = viewModelScope.launch {
            delay(if (isBoss) 3000L else 2200L)
            _uiState.update { it.copy(waveBanner = null) }
        }
    }
}
