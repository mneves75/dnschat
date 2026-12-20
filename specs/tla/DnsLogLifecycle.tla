---- MODULE DnsLogLifecycle ----
EXTENDS Naturals, FiniteSets

Chats == {"c1", "c2"}

VARIABLES
  storeLoaded,
  diskLogs,
  memLogs,
  activeQueries,
  sensitiveKeys,
  pendingPurged,
  hasRetainFilter,
  retainedSet,
  clearState

vars == <<storeLoaded, diskLogs, memLogs, activeQueries, sensitiveKeys, pendingPurged, hasRetainFilter, retainedSet, clearState>>

TypeOK ==
  /\ storeLoaded \in BOOLEAN
  /\ diskLogs \subseteq Chats
  /\ memLogs \subseteq Chats
  /\ activeQueries \subseteq Chats
  /\ sensitiveKeys \subseteq Chats
  /\ pendingPurged \subseteq Chats
  /\ hasRetainFilter \in BOOLEAN
  /\ retainedSet \subseteq Chats
  /\ clearState \in {"idle", "pending", "failed"}

Init ==
  /\ storeLoaded = FALSE
  /\ diskLogs = {"c1", "c2"}
  /\ memLogs = {}
  /\ activeQueries = {}
  /\ sensitiveKeys = {}
  /\ pendingPurged = {}
  /\ hasRetainFilter = FALSE
  /\ retainedSet = {}
  /\ clearState = "idle"

LoadStore ==
  /\ ~storeLoaded
  /\ storeLoaded' = TRUE
  /\ memLogs' = memLogs \cup {c \in diskLogs : c \notin pendingPurged /\ (~hasRetainFilter \/ c \in retainedSet)}
  /\ pendingPurged' = {}
  /\ hasRetainFilter' = FALSE
  /\ retainedSet' = {}
  /\ UNCHANGED <<diskLogs, activeQueries, sensitiveKeys, clearState>>

StartQuery(c) ==
  /\ c \in Chats
  /\ c \notin activeQueries
  /\ activeQueries' = activeQueries \cup {c}
  /\ sensitiveKeys' = sensitiveKeys \cup {c}
  /\ UNCHANGED <<storeLoaded, diskLogs, memLogs, pendingPurged, hasRetainFilter, retainedSet, clearState>>

EndQuery(c) ==
  /\ c \in activeQueries
  /\ activeQueries' = activeQueries \ {c}
  /\ sensitiveKeys' = sensitiveKeys \ {c}
  /\ memLogs' = memLogs \cup {c}
  /\ IF storeLoaded
     THEN diskLogs' = memLogs \cup {c}
     ELSE UNCHANGED diskLogs
  /\ UNCHANGED <<storeLoaded, pendingPurged, hasRetainFilter, retainedSet, clearState>>

PurgeChat(c) ==
  /\ c \in Chats
  /\ activeQueries' = activeQueries \ {c}
  /\ sensitiveKeys' = sensitiveKeys \ {c}
  /\ memLogs' = memLogs \ {c}
  /\ IF storeLoaded
     THEN /\ diskLogs' = memLogs \ {c}
          /\ UNCHANGED pendingPurged
     ELSE /\ pendingPurged' = pendingPurged \cup {c}
          /\ UNCHANGED diskLogs
  /\ UNCHANGED <<storeLoaded, hasRetainFilter, retainedSet, clearState>>

RetainChats(keep) ==
  /\ keep \subseteq Chats
  /\ activeQueries' = activeQueries \cap keep
  /\ sensitiveKeys' = sensitiveKeys \cap keep
  /\ memLogs' = memLogs \cap keep
  /\ IF storeLoaded
     THEN /\ diskLogs' = memLogs \cap keep
          /\ UNCHANGED <<hasRetainFilter, retainedSet>>
     ELSE /\ hasRetainFilter' = TRUE
          /\ retainedSet' = IF hasRetainFilter THEN retainedSet \cap keep ELSE keep
          /\ UNCHANGED diskLogs
  /\ UNCHANGED <<storeLoaded, pendingPurged, clearState>>

BeginClear ==
  /\ clearState = "idle"
  /\ clearState' = "pending"
  /\ UNCHANGED <<storeLoaded, diskLogs, memLogs, activeQueries, sensitiveKeys, pendingPurged, hasRetainFilter, retainedSet>>

ClearSucceed ==
  /\ clearState = "pending"
  /\ storeLoaded' = TRUE
  /\ diskLogs' = {}
  /\ memLogs' = {}
  /\ activeQueries' = {}
  /\ sensitiveKeys' = {}
  /\ pendingPurged' = {}
  /\ hasRetainFilter' = FALSE
  /\ retainedSet' = {}
  /\ clearState' = "idle"

ClearFail ==
  /\ clearState = "pending"
  /\ clearState' = "failed"
  /\ UNCHANGED <<storeLoaded, diskLogs, memLogs, activeQueries, sensitiveKeys, pendingPurged, hasRetainFilter, retainedSet>>

ResetClearFlag ==
  /\ clearState = "failed"
  /\ clearState' = "idle"
  /\ UNCHANGED <<storeLoaded, diskLogs, memLogs, activeQueries, sensitiveKeys, pendingPurged, hasRetainFilter, retainedSet>>

Stutter ==
  UNCHANGED vars

Next ==
  \/ LoadStore
  \/ \E c \in Chats : StartQuery(c)
  \/ \E c \in Chats : EndQuery(c)
  \/ \E c \in Chats : PurgeChat(c)
  \/ \E keep \in SUBSET Chats : RetainChats(keep)
  \/ BeginClear
  \/ ClearSucceed
  \/ ClearFail
  \/ ResetClearFlag
  \/ Stutter

Spec == Init /\ [][Next]_vars

SensitiveMatchesActive ==
  sensitiveKeys = activeQueries

NoPreLoadClobber ==
  ~storeLoaded => diskLogs = {"c1", "c2"}

PendingFiltersClearedWhenLoaded ==
  storeLoaded => (pendingPurged = {} /\ ~hasRetainFilter /\ retainedSet = {})

====
