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

\* 0 is no key, 1 is the key found on the device, 2 is a copy that a downgrade
\* left behind, and the others are generated.
Keys == 0..(MaxCreated + 2)

VARIABLES
  primary,      \* key stored under the main name
  deviceOnly,   \* that entry stays out of backups; an update keeps it as is
  staged,       \* copy kept while the main entry is rewritten
  primaryRead,  \* that main entry was read since it was last written
  stagedRead,   \* that copy was read since it was last written
  marker,       \* protection recorded as finished
  history,      \* key the stored history needs
  created,      \* keys generated so far
  cached,       \* key held in memory
  spare,        \* different second key held in memory, only for reading
  read,         \* step of the shared read flight
  readKey,      \* key that flight is going to return
  create,       \* step of the shared create flight
  newKey,       \* key that flight is going to return
  pc,           \* step of each caller
  got           \* key each caller received

seen == <<primaryRead, stagedRead>>
store == <<primary, deviceOnly, staged, marker, seen>>
vars == <<store, history, created, cached, spare, read, readKey, create, newKey, pc, got>>

TypeOK ==
  /\ primary \in Keys /\ staged \in Keys /\ history \in Keys
  /\ deviceOnly \in BOOLEAN /\ marker \in BOOLEAN
  /\ primaryRead \in BOOLEAN /\ stagedRead \in BOOLEAN
  /\ created \in 0..MaxCreated
  /\ cached \in Keys /\ spare \in Keys /\ readKey \in Keys /\ newKey \in Keys
  /\ read \in {"off", "read", "sawPrimary", "sawStaged", "stage", "verifyCopy", "delete",
              "readd", "verifyKey", "restore", "mark", "unstage", "done"}
  /\ create \in {"off", "check", "write", "mark", "done", "refused"}
  /\ pc \in [Actors -> {"idle", "reading", "settled", "creating", "using", "refused"}]
  /\ got \in [Actors -> Keys]

\* An older build's key, a protected key, a new install, history restored onto a
\* device that does not have its key, or an older build that generated a key while
\* a move was unfinished, which leaves two different keys.
Init ==
  /\ \/ primary = 1 /\ staged = 0 /\ deviceOnly = FALSE /\ marker = FALSE /\ history \in {0, 1}
     \/ primary = 1 /\ staged = 0 /\ deviceOnly = TRUE /\ marker = TRUE /\ history \in {0, 1}
     \/ primary = 0 /\ staged = 0 /\ deviceOnly = FALSE /\ marker = FALSE /\ history \in {0, 1}
     \/ primary = 1 /\ staged = 2 /\ deviceOnly = FALSE /\ marker \in BOOLEAN /\ history \in {0, 1, 2}
  /\ primaryRead = FALSE /\ stagedRead = FALSE
  /\ created = 0
  /\ cached = 0 /\ spare = 0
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
  /\ UNCHANGED <<store, history, created, cached, spare, readKey, create, newKey>>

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
  /\ UNCHANGED <<store, history, created, spare, read, readKey, newKey>>

\* A writer stores history encrypted with the key it received.
Finish(a) ==
  /\ pc[a] \in {"using", "refused"}
  /\ history' = IF pc[a] = "using" /\ a \in Writers THEN got[a] ELSE history
  /\ pc' = [pc EXCEPT ![a] = "idle"]
  /\ got' = [got EXCEPT ![a] = 0]
  /\ UNCHANGED <<store, created, cached, spare, read, readKey, create, newKey>>

------------------------------------------------------------------------------
(* Read flight. "Deferred" is any failed SecureStore call: the key is still *)
(* returned and a later launch finishes the protection.                     *)

ReadUnchanged == UNCHANGED <<history, created, cached, create, newKey, pc, got>>

EntriesUnchanged == UNCHANGED <<primary, deviceOnly, staged, marker>>

SeePrimary == primaryRead' = (primary # 0) /\ UNCHANGED stagedRead
SeeStaged == stagedRead' = (staged # 0) /\ UNCHANGED primaryRead

\* Both entries are requested at once and answer in either order.
ReadOneEntry ==
  /\ read = "read"
  /\ \/ SeePrimary /\ readKey' = primary /\ read' = "sawPrimary"
     \/ SeeStaged /\ readKey' = staged /\ read' = "sawStaged"
  /\ UNCHANGED spare
  /\ EntriesUnchanged /\ ReadUnchanged

Decide(key, copy) ==
  /\ readKey' = IF key # 0 THEN key ELSE copy
  /\ spare' = IF key # 0 /\ copy \notin {0, key} THEN copy ELSE spare
  /\ read' = CASE key = 0 /\ copy = 0       -> "done"
               [] key = 0 /\ copy # 0       -> "readd"
               [] key # 0 /\ copy \notin {0, key} -> "done"
               [] key # 0 /\ copy = 0 /\ marker   -> "done"
               [] key # 0 /\ copy = 0 /\ ~marker  -> "stage"
               [] key # 0 /\ copy = key           -> "delete"

ReadOtherEntry ==
  /\ \/ read = "sawPrimary" /\ SeeStaged /\ Decide(readKey, staged)
     \/ read = "sawStaged" /\ SeePrimary /\ Decide(primary, readKey)
  /\ EntriesUnchanged /\ ReadUnchanged

StageCopy ==
  /\ read = "stage"
  /\ staged' = readKey /\ stagedRead' = FALSE
  /\ read' = "verifyCopy"
  /\ UNCHANGED <<primary, primaryRead, deviceOnly, marker, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

VerifyCopy ==
  /\ read = "verifyCopy"
  /\ SeeStaged
  /\ read' = "delete"
  /\ UNCHANGED readKey /\ EntriesUnchanged /\ UNCHANGED spare /\ ReadUnchanged

DeletePrimary ==
  /\ read = "delete"
  /\ primary' = 0 /\ primaryRead' = FALSE /\ deviceOnly' = FALSE
  /\ read' = "readd"
  /\ UNCHANGED <<staged, stagedRead, marker, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

ReaddDeviceOnly ==
  /\ read = "readd"
  /\ primary' = readKey /\ primaryRead' = FALSE /\ deviceOnly' = TRUE
  /\ read' = "verifyKey"
  /\ UNCHANGED <<staged, stagedRead, marker, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

VerifyKey ==
  /\ read = "verifyKey"
  /\ SeePrimary
  /\ read' = "mark"
  /\ UNCHANGED readKey /\ EntriesUnchanged /\ UNCHANGED spare /\ ReadUnchanged

\* The write fails, or reading it back fails or does not match.
ReaddFails ==
  /\ read \in {"readd", "verifyKey"}
  /\ read' = "restore"
  /\ UNCHANGED <<store, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

RestoreForOlderBuild ==
  /\ read = "restore"
  /\ primary' = readKey /\ primaryRead' = FALSE
  /\ deviceOnly' = (primary # 0 /\ deviceOnly)
  /\ read' = "done"
  /\ UNCHANGED <<staged, stagedRead, marker, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

MarkProtected ==
  /\ read = "mark"
  /\ marker' = TRUE
  /\ read' = "unstage"
  /\ UNCHANGED <<primary, deviceOnly, staged, seen, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

DropCopy ==
  /\ read = "unstage"
  /\ staged' = 0 /\ stagedRead' = FALSE
  /\ read' = "done"
  /\ UNCHANGED <<primary, primaryRead, deviceOnly, marker, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

Deferred ==
  /\ read \in {"stage", "verifyCopy", "delete", "restore", "mark", "unstage"}
  /\ read' = "done"
  /\ UNCHANGED <<store, readKey>> /\ UNCHANGED spare /\ ReadUnchanged

SettleRead ==
  /\ read = "done"
  /\ read' = "off"
  /\ readKey' = 0
  /\ pc' = [a \in Actors |-> IF pc[a] = "reading" THEN "settled" ELSE pc[a]]
  /\ got' = [a \in Actors |-> IF pc[a] = "reading" THEN readKey ELSE got[a]]
  /\ UNCHANGED <<store, history, created, cached, spare, create, newKey>>

------------------------------------------------------------------------------
(* Create flight *)

CreateUnchanged == UNCHANGED <<history, spare, read, readKey, pc, got>>

CheckHistory ==
  /\ create = "check"
  /\ IF history = 0 /\ created < MaxCreated
     THEN /\ create' = "write"
          /\ created' = created + 1
          /\ newKey' = created + 3
     ELSE /\ create' = "refused"
          /\ UNCHANGED <<created, newKey>>
  /\ UNCHANGED <<store, cached>> /\ CreateUnchanged

WriteNewKey ==
  /\ create = "write"
  /\ primary' = newKey /\ primaryRead' = FALSE
  /\ deviceOnly' = (primary = 0 \/ deviceOnly)
  /\ create' = "mark"
  /\ UNCHANGED <<staged, stagedRead, marker, created, cached, newKey>> /\ CreateUnchanged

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
  /\ UNCHANGED <<primary, deviceOnly, staged, seen, created, newKey>> /\ CreateUnchanged

SettleCreate ==
  /\ create \in {"done", "refused"}
  /\ create' = "off"
  /\ newKey' = 0
  /\ pc' = [a \in Actors |->
              IF pc[a] # "creating" THEN pc[a]
              ELSE IF create = "done" THEN "using" ELSE "refused"]
  /\ got' = [a \in Actors |-> IF pc[a] = "creating" THEN newKey ELSE got[a]]
  /\ UNCHANGED <<store, history, created, cached, spare, read, readKey>>

------------------------------------------------------------------------------

\* The process dies: memory is gone, storage stays as it was.
Killed ==
  /\ cached' = 0 /\ spare' = 0
  /\ read' = "off" /\ readKey' = 0
  /\ create' = "off" /\ newKey' = 0
  /\ pc' = [a \in Actors |-> "idle"]
  /\ got' = [a \in Actors |-> 0]
  /\ UNCHANGED <<store, history, created>>

Next ==
  \/ \E a \in Actors : Begin(a) \/ Resume(a) \/ Finish(a)
  \/ ReadOneEntry \/ ReadOtherEntry \/ StageCopy \/ VerifyCopy \/ DeletePrimary
  \/ ReaddDeviceOnly \/ VerifyKey \/ ReaddFails \/ RestoreForOlderBuild
  \/ MarkProtected \/ DropCopy \/ Deferred \/ SettleRead
  \/ CheckHistory \/ WriteNewKey \/ WriteNewKeyFails \/ MarkNewKey \/ SettleCreate
  \/ Killed

Spec == Init /\ [][Next]_vars

------------------------------------------------------------------------------

Stored(key) == key \in {primary, staged}

\* No step takes the last stored copy of the key the history needs.
HistoryKeyNeverLost ==
  [][(history # 0 /\ Stored(history)) => Stored(history)']_vars

\* While history exists, the main entry only ever receives a key already stored.
NoReplacementOverCiphertext ==
  [][history # 0 => primary' \in {0, primary, staged}]_vars

\* An entry is only removed once the other one was read back with the same key.
RemovedOnlyAfterReadBack ==
  [][/\ (primary # 0 /\ primary' = 0) => (stagedRead /\ staged = primary)
     /\ (staged # 0 /\ staged' = 0) => (primaryRead /\ primary = staged)]_vars

\* Two different keys may each belong to some history, so both stay.
BothKeysKept ==
  [][(primary # 0 /\ staged \notin {0, primary}) =>
       (primary' = primary /\ staged' = staged)]_vars

\* Everyone holding a key holds the same one, and it is the stored one.
OneKeyInUse ==
  \A a, b \in Actors :
    (pc[a] = "using" /\ pc[b] = "using") => (got[a] = got[b] /\ Stored(got[a]))

\* Whoever may read holds a key that opens the history, or the spare does. If it
\* did not, the app would set the history aside as corrupt.
HistoryIsReadable ==
  \A a \in Readers :
    (pc[a] = "using" /\ history # 0) => history \in {got[a], spare}

\* The marker only claims what is true, so no launch skips a pending move.
MarkerIsHonest ==
  (marker /\ staged = 0 /\ primary # 0) => deviceOnly
====
