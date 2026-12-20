---- MODULE StorageCacheQueue ----
EXTENDS Naturals

CONSTANTS MaxVersion

VARIABLES
  diskVersion,
  cacheState,
  cacheVersion,
  diskBackup,
  backupDeletedByUser,
  queueBusy,
  readerState,
  readerSnapshot

vars == <<diskVersion, cacheState, cacheVersion, diskBackup, backupDeletedByUser, queueBusy, readerState, readerSnapshot>>

TypeOK ==
  /\ diskVersion \in 0..MaxVersion
  /\ cacheState \in {"cold", "warm"}
  /\ cacheVersion \in 0..MaxVersion
  /\ diskBackup \in {"absent", "present"}
  /\ backupDeletedByUser \in BOOLEAN
  /\ queueBusy \in BOOLEAN
  /\ readerState \in {"idle", "reading", "quarantineQueued"}
  /\ readerSnapshot \in 0..MaxVersion

Init ==
  /\ diskVersion = 0
  /\ cacheState = "cold"
  /\ cacheVersion = 0
  /\ diskBackup = "absent"
  /\ backupDeletedByUser = FALSE
  /\ queueBusy = FALSE
  /\ readerState = "idle"
  /\ readerSnapshot = 0

BeginMutation ==
  /\ ~queueBusy
  /\ diskVersion < MaxVersion
  /\ queueBusy' = TRUE
  /\ UNCHANGED <<diskVersion, cacheState, cacheVersion, diskBackup, backupDeletedByUser, readerState, readerSnapshot>>

CommitMutation ==
  /\ queueBusy
  /\ diskVersion < MaxVersion
  /\ diskVersion' = diskVersion + 1
  /\ cacheState' = "warm"
  /\ cacheVersion' = diskVersion + 1
  /\ queueBusy' = FALSE
  /\ UNCHANGED <<diskBackup, backupDeletedByUser, readerState, readerSnapshot>>

FailMutation ==
  /\ queueBusy
  /\ cacheState' = "cold"
  /\ cacheVersion' = 0
  /\ queueBusy' = FALSE
  /\ UNCHANGED <<diskVersion, diskBackup, backupDeletedByUser, readerState, readerSnapshot>>

DeleteChatAndBackup ==
  /\ ~queueBusy
  /\ diskVersion < MaxVersion
  /\ diskVersion' = diskVersion + 1
  /\ diskBackup' = "absent"
  /\ backupDeletedByUser' = TRUE
  /\ cacheState' = "cold"
  /\ cacheVersion' = 0
  /\ UNCHANGED <<queueBusy, readerState, readerSnapshot>>

BeginLoadRead ==
  /\ readerState = "idle"
  /\ readerState' = "reading"
  /\ readerSnapshot' = diskVersion
  /\ UNCHANGED <<diskVersion, cacheState, cacheVersion, diskBackup, backupDeletedByUser, queueBusy>>

QueueQuarantineBackup ==
  /\ readerState = "reading"
  /\ readerState' = "quarantineQueued"
  /\ UNCHANGED <<diskVersion, cacheState, cacheVersion, diskBackup, backupDeletedByUser, queueBusy, readerSnapshot>>

FinishQuarantineBackup ==
  /\ readerState = "quarantineQueued"
  /\ ~queueBusy
  /\ IF readerSnapshot = diskVersion
     THEN /\ diskBackup' = "present"
          /\ backupDeletedByUser' = FALSE
     ELSE /\ UNCHANGED <<diskBackup, backupDeletedByUser>>
  /\ readerState' = "idle"
  /\ readerSnapshot' = 0
  /\ UNCHANGED <<diskVersion, cacheState, cacheVersion, queueBusy>>

FinishLoadRead ==
  /\ readerState = "reading"
  /\ readerState' = "idle"
  /\ readerSnapshot' = 0
  /\ UNCHANGED <<diskVersion, cacheState, cacheVersion, diskBackup, backupDeletedByUser, queueBusy>>

Stutter ==
  UNCHANGED vars

Next ==
  \/ BeginMutation
  \/ CommitMutation
  \/ FailMutation
  \/ DeleteChatAndBackup
  \/ BeginLoadRead
  \/ QueueQuarantineBackup
  \/ FinishQuarantineBackup
  \/ FinishLoadRead
  \/ Stutter

Spec == Init /\ [][Next]_vars

CacheMirrorsDiskWhenIdle ==
  (~queueBusy /\ cacheState = "warm") => cacheVersion = diskVersion

DeletedBackupNeverResurrected ==
  backupDeletedByUser => diskBackup = "absent"

NoLostAcceptedWrite ==
  cacheVersion <= diskVersion

====
