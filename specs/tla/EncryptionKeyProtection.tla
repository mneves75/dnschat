---- MODULE EncryptionKeyProtection ----
(***************************************************************************)
(* The key that encrypts local history, as src/services/encryptionService  *)
(* loads, protects and creates it. Callers run concurrently and interleave *)
(* at every await: one flight reads the stored key and finishes its        *)
(* device-only protection, another creates a key when none exists. Any     *)
(* SecureStore call can fail and the app can be killed at any step.        *)
(*                                                                         *)
(* __tests__/encryptionService.interleaving.spec.ts replays recorded runs  *)
(* of the real service against this module.                                *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  Writers,      \* encryptString callers: may create a missing key
  Readers,      \* decryptString callers: must never create one
  MaxCreated,   \* how many keys may ever be generated
  RecheckCache  \* the service looks at the cache again after its read flight

Actors == Writers \cup Readers

\* Key 0 is no key, key 1 is the one found on the device, others are generated.
Keys == 0..(MaxCreated + 1)

VARIABLES
  primary,      \* key stored under the main name
  deviceOnly,   \* that entry stays out of backups; an update keeps it as is
  staged,       \* verified copy kept while the main entry is rewritten
  marker,       \* protection recorded as finished
  history,      \* key the stored history needs
  created,      \* keys generated so far
  cached,       \* key held in memory
  read,         \* step of the shared read flight
  readKey,      \* key that flight is going to return
  create,       \* step of the shared create flight
  newKey,       \* key that flight is going to return
  pc,           \* step of each caller
  got           \* key each caller received

store == <<primary, deviceOnly, staged, marker>>
vars == <<store, history, created, cached, read, readKey, create, newKey, pc, got>>

TypeOK ==
  /\ primary \in Keys /\ staged \in Keys /\ history \in Keys
  /\ deviceOnly \in BOOLEAN /\ marker \in BOOLEAN
  /\ created \in 0..MaxCreated
  /\ cached \in Keys /\ readKey \in Keys /\ newKey \in Keys
  /\ read \in {"off", "read", "stage", "delete", "readd", "restore", "mark", "unstage", "done"}
  /\ create \in {"off", "check", "write", "mark", "done", "refused"}
  /\ pc \in [Actors -> {"idle", "reading", "settled", "creating", "using", "refused"}]
  /\ got \in [Actors -> Keys]

\* An older build's key, a protected key, a new install, or history restored
\* onto a device that does not have its key.
Init ==
  /\ \/ primary = 1 /\ deviceOnly = FALSE /\ marker = FALSE /\ history \in {0, 1}
     \/ primary = 1 /\ deviceOnly = TRUE /\ marker = TRUE /\ history \in {0, 1}
     \/ primary = 0 /\ deviceOnly = FALSE /\ marker = FALSE /\ history \in {0, 1}
  /\ staged = 0
  /\ created = 0
  /\ cached = 0
  /\ read = "off" /\ readKey = 0
  /\ create = "off" /\ newKey = 0
  /\ pc = [a \in Actors |-> "idle"]
  /\ got = [a \in Actors |-> 0]

------------------------------------------------------------------------------
(* Callers *)

Use(a, key) ==
  /\ pc' = [pc EXCEPT ![a] = "using"]
  /\ got' = [got EXCEPT ![a] = key]

Begin(a) ==
  /\ pc[a] = "idle"
  /\ IF cached # 0
     THEN Use(a, cached) /\ UNCHANGED read
     ELSE /\ pc' = [pc EXCEPT ![a] = "reading"]
          /\ read' = IF read = "off" THEN "read" ELSE read
          /\ UNCHANGED got
  /\ UNCHANGED <<store, history, created, cached, readKey, create, newKey>>

\* The caller resumes after its read flight; others may have run in between.
Resume(a) ==
  /\ pc[a] = "settled"
  /\ \/ /\ RecheckCache /\ cached # 0
        /\ Use(a, cached)
        /\ UNCHANGED <<cached, create>>
     \/ /\ ~(RecheckCache /\ cached # 0)
        /\ got[a] # 0
        /\ cached' = got[a]
        /\ Use(a, got[a])
        /\ UNCHANGED create
     \/ /\ ~(RecheckCache /\ cached # 0)
        /\ got[a] = 0
        /\ a \in Readers
        /\ pc' = [pc EXCEPT ![a] = "refused"]
        /\ UNCHANGED <<cached, create, got>>
     \/ /\ ~(RecheckCache /\ cached # 0)
        /\ got[a] = 0
        /\ a \in Writers
        /\ pc' = [pc EXCEPT ![a] = "creating"]
        /\ create' = IF create = "off" THEN "check" ELSE create
        /\ UNCHANGED <<cached, got>>
  /\ UNCHANGED <<store, history, created, read, readKey, newKey>>

\* A writer stores history encrypted with the key it received.
Finish(a) ==
  /\ pc[a] \in {"using", "refused"}
  /\ history' = IF pc[a] = "using" /\ a \in Writers THEN got[a] ELSE history
  /\ pc' = [pc EXCEPT ![a] = "idle"]
  /\ got' = [got EXCEPT ![a] = 0]
  /\ UNCHANGED <<store, created, cached, read, readKey, create, newKey>>

------------------------------------------------------------------------------
(* Read flight. "Deferred" is any failed SecureStore call: the key is still *)
(* returned and a later launch finishes the protection.                     *)

ReadUnchanged == UNCHANGED <<history, created, cached, create, newKey, pc, got>>

ReadStore ==
  /\ read = "read"
  /\ readKey' = IF primary # 0 THEN primary ELSE staged
  /\ read' = CASE primary = 0 /\ staged = 0          -> "done"
               [] primary = 0 /\ staged # 0          -> "readd"
               [] staged # 0 /\ staged # primary     -> "done"
               [] staged = 0 /\ marker               -> "done"
               [] staged = 0 /\ ~marker              -> "stage"
               [] OTHER                              -> "delete"
  /\ UNCHANGED store /\ ReadUnchanged

StageCopy ==
  /\ read = "stage"
  /\ staged' = readKey
  /\ read' = "delete"
  /\ UNCHANGED <<primary, deviceOnly, marker, readKey>> /\ ReadUnchanged

DeletePrimary ==
  /\ read = "delete"
  /\ primary' = 0 /\ deviceOnly' = FALSE
  /\ read' = "readd"
  /\ UNCHANGED <<staged, marker, readKey>> /\ ReadUnchanged

ReaddDeviceOnly ==
  /\ read = "readd"
  /\ primary' = readKey /\ deviceOnly' = TRUE
  /\ read' = "mark"
  /\ UNCHANGED <<staged, marker, readKey>> /\ ReadUnchanged

\* The write itself fails, or it lands and reading it back does not match.
ReaddFails ==
  /\ read = "readd"
  /\ read' = "restore"
  /\ \/ UNCHANGED <<primary, deviceOnly>>
     \/ primary' = readKey /\ deviceOnly' = TRUE
  /\ UNCHANGED <<staged, marker, readKey>> /\ ReadUnchanged

RestoreForOlderBuild ==
  /\ read = "restore"
  /\ primary' = readKey
  /\ deviceOnly' = (primary # 0 /\ deviceOnly)
  /\ read' = "done"
  /\ UNCHANGED <<staged, marker, readKey>> /\ ReadUnchanged

MarkProtected ==
  /\ read = "mark"
  /\ marker' = TRUE
  /\ read' = "unstage"
  /\ UNCHANGED <<primary, deviceOnly, staged, readKey>> /\ ReadUnchanged

DropCopy ==
  /\ read = "unstage"
  /\ staged' = 0
  /\ read' = "done"
  /\ UNCHANGED <<primary, deviceOnly, marker, readKey>> /\ ReadUnchanged

Deferred ==
  /\ read \in {"stage", "delete", "restore", "mark", "unstage"}
  /\ read' = "done"
  /\ UNCHANGED <<store, readKey>> /\ ReadUnchanged

SettleRead ==
  /\ read = "done"
  /\ read' = "off"
  /\ readKey' = 0
  /\ pc' = [a \in Actors |-> IF pc[a] = "reading" THEN "settled" ELSE pc[a]]
  /\ got' = [a \in Actors |-> IF pc[a] = "reading" THEN readKey ELSE got[a]]
  /\ UNCHANGED <<store, history, created, cached, create, newKey>>

------------------------------------------------------------------------------
(* Create flight *)

CreateUnchanged == UNCHANGED <<history, read, readKey, pc, got>>

CheckHistory ==
  /\ create = "check"
  /\ IF history = 0 /\ created < MaxCreated
     THEN /\ create' = "write"
          /\ created' = created + 1
          /\ newKey' = created + 2
     ELSE /\ create' = "refused"
          /\ UNCHANGED <<created, newKey>>
  /\ UNCHANGED <<store, cached>> /\ CreateUnchanged

WriteNewKey ==
  /\ create = "write"
  /\ primary' = newKey
  /\ deviceOnly' = (primary = 0 \/ deviceOnly)
  /\ create' = "mark"
  /\ UNCHANGED <<staged, marker, created, cached, newKey>> /\ CreateUnchanged

WriteNewKeyFails ==
  /\ create = "write"
  /\ create' = "refused"
  /\ newKey' = 0
  /\ UNCHANGED <<store, created, cached>> /\ CreateUnchanged

MarkNewKey ==
  /\ create = "mark"
  /\ marker' \in {marker, TRUE}
  /\ create' = "done"
  /\ cached' = newKey
  /\ UNCHANGED <<primary, deviceOnly, staged, created, newKey>> /\ CreateUnchanged

SettleCreate ==
  /\ create \in {"done", "refused"}
  /\ create' = "off"
  /\ newKey' = 0
  /\ pc' = [a \in Actors |->
              IF pc[a] # "creating" THEN pc[a]
              ELSE IF create = "done" THEN "using" ELSE "refused"]
  /\ got' = [a \in Actors |-> IF pc[a] = "creating" THEN newKey ELSE got[a]]
  /\ UNCHANGED <<store, history, created, cached, read, readKey>>

------------------------------------------------------------------------------

\* The process dies: memory is gone, storage stays as it was.
Killed ==
  /\ cached' = 0
  /\ read' = "off" /\ readKey' = 0
  /\ create' = "off" /\ newKey' = 0
  /\ pc' = [a \in Actors |-> "idle"]
  /\ got' = [a \in Actors |-> 0]
  /\ UNCHANGED <<store, history, created>>

Next ==
  \/ \E a \in Actors : Begin(a) \/ Resume(a) \/ Finish(a)
  \/ ReadStore \/ StageCopy \/ DeletePrimary
  \/ ReaddDeviceOnly \/ ReaddFails \/ RestoreForOlderBuild
  \/ MarkProtected \/ DropCopy \/ Deferred \/ SettleRead
  \/ CheckHistory \/ WriteNewKey \/ WriteNewKeyFails \/ MarkNewKey \/ SettleCreate
  \/ Killed

Spec == Init /\ [][Next]_vars

------------------------------------------------------------------------------

Stored(key) == key \in {primary, staged}

\* No step takes the last stored copy of the key the history needs.
HistoryKeyNeverLost ==
  [][(history # 0 /\ Stored(history)) => Stored(history)']_vars

\* A generated key never lands on a device whose history needs another one.
NoReplacementOverCiphertext ==
  history # 0 => primary \in {0, history}

\* Everyone holding a key holds the same one, and it is the stored one.
OneKeyInUse ==
  \A a \in Actors : pc[a] = "using" => Stored(got[a])

\* The marker only claims what is true, so no launch skips a pending move.
MarkerIsHonest ==
  (marker /\ staged = 0 /\ primary # 0) => deviceOnly
====
