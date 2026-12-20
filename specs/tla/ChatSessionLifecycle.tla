---- MODULE ChatSessionLifecycle ----
EXTENDS Naturals, FiniteSets

Chats == {"c1", "c2"}

VARIABLES
  diskChats,
  chats,
  selectedChat,
  loadGen,
  inFlightLoadGen,
  loadSnapshot,
  sendState,
  sendChat,
  deletedDuringSend,
  errorKind

vars == <<diskChats, chats, selectedChat, loadGen, inFlightLoadGen, loadSnapshot, sendState, sendChat, deletedDuringSend, errorKind>>

TypeOK ==
  /\ diskChats \subseteq Chats
  /\ chats \subseteq Chats
  /\ selectedChat \in Chats \cup {"none"}
  /\ loadGen \in 0..3
  /\ inFlightLoadGen \in 0..3
  /\ loadSnapshot \subseteq Chats
  /\ sendState \in {"idle", "sending"}
  /\ sendChat \in Chats \cup {"none"}
  /\ deletedDuringSend \in BOOLEAN
  /\ errorKind \in {"none", "dns", "storage"}

Init ==
  /\ diskChats = {"c1"}
  /\ chats = {"c1"}
  /\ selectedChat = "c1"
  /\ loadGen = 0
  /\ inFlightLoadGen = 0
  /\ loadSnapshot = {}
  /\ sendState = "idle"
  /\ sendChat = "none"
  /\ deletedDuringSend = FALSE
  /\ errorKind = "none"

BeginLoad ==
  /\ inFlightLoadGen = 0
  /\ loadGen < 3
  /\ loadGen' = loadGen + 1
  /\ inFlightLoadGen' = loadGen + 1
  /\ loadSnapshot' = diskChats
  /\ UNCHANGED <<diskChats, chats, selectedChat, sendState, sendChat, deletedDuringSend, errorKind>>

FinishLoad ==
  /\ inFlightLoadGen > 0
  /\ IF inFlightLoadGen = loadGen
     THEN /\ chats' = loadSnapshot
          /\ selectedChat' = IF selectedChat \in loadSnapshot
                             THEN selectedChat
                             ELSE IF "c1" \in loadSnapshot
                                  THEN "c1"
                                  ELSE IF "c2" \in loadSnapshot THEN "c2" ELSE "none"
     ELSE UNCHANGED <<chats, selectedChat>>
  /\ inFlightLoadGen' = 0
  /\ loadSnapshot' = {}
  /\ UNCHANGED <<diskChats, loadGen, sendState, sendChat, deletedDuringSend, errorKind>>

CreateChat(c) ==
  /\ c \in Chats
  /\ c \notin chats
  /\ ~(sendState = "sending" /\ sendChat = c)
  /\ loadGen < 3
  /\ diskChats' = diskChats \cup {c}
  /\ chats' = chats \cup {c}
  /\ selectedChat' = c
  /\ loadGen' = loadGen + 1
  /\ errorKind' = "none"
  /\ UNCHANGED <<inFlightLoadGen, loadSnapshot, sendState, sendChat, deletedDuringSend>>

DeleteChat(c) ==
  /\ c \in chats
  /\ loadGen < 3
  /\ diskChats' = diskChats \ {c}
  /\ chats' = chats \ {c}
  /\ selectedChat' = IF selectedChat = c THEN "none" ELSE selectedChat
  /\ loadGen' = loadGen + 1
  /\ IF sendState = "sending" /\ sendChat = c THEN deletedDuringSend' = TRUE ELSE UNCHANGED deletedDuringSend
  /\ UNCHANGED <<inFlightLoadGen, loadSnapshot, sendState, sendChat, errorKind>>

SelectChat(c) ==
  /\ c \in chats
  /\ selectedChat' = c
  /\ UNCHANGED <<diskChats, chats, loadGen, inFlightLoadGen, loadSnapshot, sendState, sendChat, deletedDuringSend, errorKind>>

StartSend ==
  /\ sendState = "idle"
  /\ selectedChat \in chats
  /\ sendState' = "sending"
  /\ sendChat' = selectedChat
  /\ deletedDuringSend' = FALSE
  /\ errorKind' = "none"
  /\ UNCHANGED <<diskChats, chats, selectedChat, loadGen, inFlightLoadGen, loadSnapshot>>

SendSucceed ==
  /\ sendState = "sending"
  /\ IF ~deletedDuringSend /\ sendChat \in chats
     THEN errorKind' = "none"
     ELSE UNCHANGED errorKind
  /\ sendState' = "idle"
  /\ sendChat' = "none"
  /\ deletedDuringSend' = FALSE
  /\ UNCHANGED <<diskChats, chats, selectedChat, loadGen, inFlightLoadGen, loadSnapshot>>

SendFailDns ==
  /\ sendState = "sending"
  /\ IF ~deletedDuringSend /\ sendChat \in chats
     THEN errorKind' = "dns"
     ELSE UNCHANGED errorKind
  /\ sendState' = "idle"
  /\ sendChat' = "none"
  /\ deletedDuringSend' = FALSE
  /\ UNCHANGED <<diskChats, chats, selectedChat, loadGen, inFlightLoadGen, loadSnapshot>>

Stutter ==
  UNCHANGED vars

Next ==
  \/ BeginLoad
  \/ FinishLoad
  \/ \E c \in Chats : CreateChat(c)
  \/ \E c \in Chats : DeleteChat(c)
  \/ \E c \in Chats : SelectChat(c)
  \/ StartSend
  \/ SendSucceed
  \/ SendFailDns
  \/ Stutter

Spec == Init /\ [][Next]_vars

SelectedChatValid ==
  selectedChat = "none" \/ selectedChat \in chats

SendChatInvariant ==
  sendState = "idle" => (sendChat = "none" /\ ~deletedDuringSend)

NoResurrectionOnSend ==
  (sendState = "sending" /\ deletedDuringSend) => sendChat \notin chats

StaleLoadNeverWins ==
  chats = diskChats

====
