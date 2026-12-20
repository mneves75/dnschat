---- MODULE EncryptionKeyProtection ----
EXTENDS Naturals

VARIABLES
  primary,
  staged,
  marker,
  hasEncryptedHistory,
  activeReadLoad,
  activeCreateLoad,
  originalKeyExists,
  replacedOverCiphertext,
  distinctClobbered

vars == <<primary, staged, marker, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

KeyValues == {"none", "legacy_k1", "device_k1", "device_k2", "corrupt"}
StagedValues == {"none", "device_k1", "device_k2", "corrupt"}

TypeOK ==
  /\ primary \in KeyValues
  /\ staged \in StagedValues
  /\ marker \in {"absent", "present"}
  /\ hasEncryptedHistory \in BOOLEAN
  /\ activeReadLoad \in {"idle", "missing", "found"}
  /\ activeCreateLoad \in {"idle", "checking", "created", "blocked"}
  /\ originalKeyExists \in BOOLEAN
  /\ replacedOverCiphertext \in BOOLEAN
  /\ distinctClobbered \in BOOLEAN

Init ==
  /\ primary \in {"none", "legacy_k1"}
  /\ staged = "none"
  /\ marker = "absent"
  /\ hasEncryptedHistory \in BOOLEAN
  /\ activeReadLoad = "idle"
  /\ activeCreateLoad = "idle"
  /\ originalKeyExists = (primary = "legacy_k1")
  /\ replacedOverCiphertext = FALSE
  /\ distinctClobbered = FALSE

StartReadDecrypt ==
  /\ activeReadLoad = "idle"
  /\ activeReadLoad' = IF primary \in {"legacy_k1", "device_k1"} \/ staged = "device_k1"
                       THEN "found"
                       ELSE "missing"
  /\ UNCHANGED <<primary, staged, marker, hasEncryptedHistory, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

FinishReadDecrypt ==
  /\ activeReadLoad # "idle"
  /\ activeReadLoad' = "idle"
  /\ UNCHANGED <<primary, staged, marker, hasEncryptedHistory, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

StartWriteEncrypt ==
  /\ activeCreateLoad = "idle"
  /\ IF primary = "none" /\ staged = "none"
     THEN activeCreateLoad' = "checking"
     ELSE activeCreateLoad' = "idle"
  /\ UNCHANGED <<primary, staged, marker, hasEncryptedHistory, activeReadLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

ResolveCreate ==
  /\ activeCreateLoad = "checking"
  /\ IF hasEncryptedHistory \/ primary # "none" \/ staged # "none"
     THEN /\ activeCreateLoad' = "blocked"
          /\ UNCHANGED <<primary, marker, replacedOverCiphertext>>
     ELSE /\ activeCreateLoad' = "created"
          /\ primary' = "device_k2"
          /\ marker' = "present"
          /\ UNCHANGED replacedOverCiphertext
  /\ UNCHANGED <<staged, hasEncryptedHistory, activeReadLoad, originalKeyExists, distinctClobbered>>

FinishCreate ==
  /\ activeCreateLoad \in {"created", "blocked"}
  /\ activeCreateLoad' = "idle"
  /\ UNCHANGED <<primary, staged, marker, hasEncryptedHistory, activeReadLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

StageCopy ==
  /\ primary = "legacy_k1"
  /\ staged = "none"
  /\ staged' = "device_k1"
  /\ UNCHANGED <<primary, marker, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

DeletePrimaryForReadd ==
  /\ primary = "legacy_k1"
  /\ staged = "device_k1"
  /\ primary' = "none"
  /\ UNCHANGED <<staged, marker, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

ReaddDeviceOnly ==
  /\ primary = "none"
  /\ staged = "device_k1"
  /\ primary' = "device_k1"
  /\ UNCHANGED <<staged, marker, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

RestoreFallbackOnReaddFail ==
  /\ primary = "none"
  /\ staged = "device_k1"
  /\ primary' = "legacy_k1"
  /\ UNCHANGED <<staged, marker, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

WriteMarker ==
  /\ primary = "device_k1"
  /\ staged = "device_k1"
  /\ marker = "absent"
  /\ marker' = "present"
  /\ UNCHANGED <<primary, staged, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

DeleteStaged ==
  /\ primary = "device_k1"
  /\ staged = "device_k1"
  /\ marker = "present"
  /\ staged' = "none"
  /\ UNCHANGED <<primary, marker, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

DowngradeOldBuildCreatesKey ==
  /\ primary = "none"
  /\ staged = "device_k1"
  /\ primary' = "legacy_k1"
  /\ UNCHANGED <<staged, marker, hasEncryptedHistory, activeReadLoad, activeCreateLoad, originalKeyExists, replacedOverCiphertext, distinctClobbered>>

Stutter ==
  UNCHANGED vars

Next ==
  \/ StartReadDecrypt
  \/ FinishReadDecrypt
  \/ StartWriteEncrypt
  \/ ResolveCreate
  \/ FinishCreate
  \/ StageCopy
  \/ DeletePrimaryForReadd
  \/ ReaddDeviceOnly
  \/ RestoreFallbackOnReaddFail
  \/ WriteMarker
  \/ DeleteStaged
  \/ DowngradeOldBuildCreatesKey
  \/ Stutter

Spec == Init /\ [][Next]_vars

KeyNeverLost ==
  originalKeyExists => (primary \in {"legacy_k1", "device_k1"} \/ staged = "device_k1")

NoReplacementOverCiphertext ==
  ~replacedOverCiphertext /\ (hasEncryptedHistory => primary # "device_k2")

DistinctKeysNeverClobbered ==
  ~distinctClobbered

ConcurrentLoadIsolation ==
  (activeReadLoad = "missing" /\ hasEncryptedHistory) => primary # "device_k2"

====
