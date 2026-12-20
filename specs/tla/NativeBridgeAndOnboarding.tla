---- MODULE NativeBridgeAndOnboarding ----
EXTENDS Naturals

VARIABLES
  capState,
  capGen,
  probeGen,
  sanitizerState,
  onbLoaded,
  onbStep,
  onbCompleted,
  echoActive,
  echoMatches,
  composerCleared

vars == <<capState, capGen, probeGen, sanitizerState, onbLoaded, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

TypeOK ==
  /\ capState \in {"empty", "cachedValid", "cachedPermFail", "probing"}
  /\ capGen \in 0..2
  /\ probeGen \in 0..2
  /\ sanitizerState \in {"unknown", "ready", "transientFail", "permFail"}
  /\ onbLoaded \in BOOLEAN
  /\ onbStep \in 0..4
  /\ onbCompleted \in BOOLEAN
  /\ echoActive \in BOOLEAN
  /\ echoMatches \in BOOLEAN
  /\ composerCleared \in BOOLEAN

Init ==
  /\ capState = "empty"
  /\ capGen = 0
  /\ probeGen = 0
  /\ sanitizerState = "unknown"
  /\ onbLoaded = FALSE
  /\ onbStep = 0
  /\ onbCompleted = FALSE
  /\ echoActive = FALSE
  /\ echoMatches = FALSE
  /\ composerCleared = FALSE

StartProbe ==
  /\ capState = "empty"
  /\ capState' = "probing"
  /\ probeGen' = capGen
  /\ UNCHANGED <<capGen, sanitizerState, onbLoaded, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

ProbeSanitizerTransientFail ==
  /\ capState = "probing"
  /\ sanitizerState' = "transientFail"
  /\ capState' = "empty"
  /\ UNCHANGED <<capGen, probeGen, onbLoaded, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

ProbeSanitizerPermFail ==
  /\ capState = "probing"
  /\ sanitizerState' = "permFail"
  /\ capState' = IF probeGen = capGen THEN "cachedPermFail" ELSE "empty"
  /\ UNCHANGED <<capGen, probeGen, onbLoaded, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

ProbeSucceed ==
  /\ capState = "probing"
  /\ sanitizerState' = "ready"
  /\ capState' = IF probeGen = capGen THEN "cachedValid" ELSE "empty"
  /\ UNCHANGED <<capGen, probeGen, onbLoaded, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

InvalidateCaps ==
  /\ capGen < 2
  /\ capGen' = capGen + 1
  /\ capState' = "empty"
  /\ UNCHANGED <<probeGen, sanitizerState, onbLoaded, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

OnbLoad ==
  /\ ~onbLoaded
  /\ onbLoaded' = TRUE
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

OnbNext ==
  /\ onbLoaded
  /\ ~onbCompleted
  /\ onbStep < 4
  /\ onbStep' = onbStep + 1
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, onbCompleted, echoActive, echoMatches, composerCleared>>

OnbPrev ==
  /\ onbLoaded
  /\ ~onbCompleted
  /\ onbStep > 0
  /\ onbStep' = onbStep - 1
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, onbStep, onbCompleted, echoActive, echoMatches, composerCleared>>

OnbComplete ==
  /\ onbLoaded
  /\ ~onbCompleted
  /\ onbCompleted' = TRUE
  /\ onbStep' = 4
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, echoActive, echoMatches, composerCleared>>

OnbReset ==
  /\ onbLoaded
  /\ onbCompleted' = FALSE
  /\ onbStep' = 0
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, echoActive, echoMatches, composerCleared>>

SendStart ==
  /\ ~echoActive
  /\ echoActive' = TRUE
  /\ echoMatches' = FALSE
  /\ composerCleared' = FALSE
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, onbStep, onbCompleted>>

SendRejected ==
  /\ echoActive
  /\ echoActive' = FALSE
  /\ echoMatches' = FALSE
  /\ composerCleared' = FALSE
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, onbStep, onbCompleted>>

ChangeTextMatch ==
  /\ echoActive
  /\ echoMatches' = TRUE
  /\ composerCleared' = TRUE
  /\ echoActive' = FALSE
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, onbStep, onbCompleted>>

ChangeTextDistinct ==
  /\ echoActive
  /\ echoMatches' = FALSE
  /\ composerCleared' = FALSE
  /\ echoActive' = FALSE
  /\ UNCHANGED <<capState, capGen, probeGen, sanitizerState, onbLoaded, onbStep, onbCompleted>>

Stutter ==
  UNCHANGED vars

Next ==
  \/ StartProbe
  \/ ProbeSanitizerTransientFail
  \/ ProbeSanitizerPermFail
  \/ ProbeSucceed
  \/ InvalidateCaps
  \/ OnbLoad
  \/ OnbNext
  \/ OnbPrev
  \/ OnbComplete
  \/ OnbReset
  \/ SendStart
  \/ SendRejected
  \/ ChangeTextMatch
  \/ ChangeTextDistinct
  \/ Stutter

Spec == Init /\ [][Next]_vars

TransientErrorNeverCached ==
  sanitizerState = "transientFail" => capState # "cachedPermFail"

CompletedAlwaysAtLastStep ==
  onbCompleted => onbStep = 4

NonMatchingInputNeverWiped ==
  (composerCleared) => echoMatches

====
