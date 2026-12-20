---- MODULE DnsQueryLifecycle ----
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS MaxAttempts, MaxBudgetUnits

Rungs == <<"native", "udp", "tcp">>

VARIABLES
  phase,
  attempt,
  rungIdx,
  appState,
  queryToken,
  bgToken,
  elapsed,
  openSockets,
  logStatus,
  staleSuccess

vars == <<phase, attempt, rungIdx, appState, queryToken, bgToken, elapsed, openSockets, logStatus, staleSuccess>>

TypeOK ==
  /\ phase \in {"Idle", "Running", "Backoff", "Succeeded", "Failed", "Cancelled"}
  /\ attempt \in 0..MaxAttempts
  /\ rungIdx \in 0..Len(Rungs)
  /\ appState \in {"active", "background"}
  /\ queryToken \in 0..2
  /\ bgToken \in 0..2
  /\ elapsed \in 0..MaxBudgetUnits
  /\ openSockets \in 0..1
  /\ logStatus \in {"none", "pending", "success", "failure", "cancelled"}
  /\ staleSuccess \in BOOLEAN

Init ==
  /\ phase = "Idle"
  /\ attempt = 0
  /\ rungIdx = 0
  /\ appState = "active"
  /\ queryToken = 0
  /\ bgToken = 0
  /\ elapsed = 0
  /\ openSockets = 0
  /\ logStatus = "none"
  /\ staleSuccess = FALSE

Start ==
  /\ phase = "Idle"
  /\ appState = "active"
  /\ phase' = "Running"
  /\ attempt' = 1
  /\ rungIdx' = 1
  /\ queryToken' = bgToken
  /\ elapsed' = 0
  /\ openSockets' = 1
  /\ logStatus' = "pending"
  /\ UNCHANGED <<appState, bgToken, staleSuccess>>

RungSucceed ==
  /\ phase = "Running"
  /\ appState = "active"
  /\ queryToken = bgToken
  /\ elapsed < MaxBudgetUnits
  /\ phase' = "Succeeded"
  /\ openSockets' = 0
  /\ logStatus' = "success"
  /\ staleSuccess' = (appState # "active" \/ queryToken # bgToken)
  /\ UNCHANGED <<attempt, rungIdx, appState, queryToken, bgToken, elapsed>>

RungFail ==
  /\ phase = "Running"
  /\ appState = "active"
  /\ queryToken = bgToken
  /\ elapsed < MaxBudgetUnits
  /\ \/ /\ rungIdx < Len(Rungs)
        /\ rungIdx' = rungIdx + 1
        /\ elapsed' = elapsed + 1
        /\ openSockets' = IF elapsed + 1 < MaxBudgetUnits THEN 1 ELSE 0
        /\ IF elapsed + 1 >= MaxBudgetUnits
           THEN /\ phase' = "Failed"
                /\ logStatus' = "failure"
           ELSE /\ phase' = "Running"
                /\ logStatus' = "pending"
        /\ UNCHANGED attempt
     \/ /\ rungIdx = Len(Rungs)
        /\ IF attempt < MaxAttempts /\ elapsed + 1 < MaxBudgetUnits
           THEN /\ phase' = "Backoff"
                /\ elapsed' = elapsed + 1
                /\ openSockets' = 0
                /\ logStatus' = "pending"
                /\ UNCHANGED <<attempt, rungIdx>>
           ELSE /\ phase' = "Failed"
                /\ elapsed' = IF elapsed + 1 <= MaxBudgetUnits THEN elapsed + 1 ELSE MaxBudgetUnits
                /\ openSockets' = 0
                /\ logStatus' = "failure"
                /\ UNCHANGED <<attempt, rungIdx>>
  /\ UNCHANGED <<appState, queryToken, bgToken, staleSuccess>>

RungBudgetExhausted ==
  /\ phase = "Running"
  /\ appState = "active"
  /\ queryToken = bgToken
  /\ phase' = "Failed"
  /\ elapsed' = MaxBudgetUnits
  /\ openSockets' = 0
  /\ logStatus' = "failure"
  /\ UNCHANGED <<attempt, rungIdx, appState, queryToken, bgToken, staleSuccess>>

BackoffDone ==
  /\ phase = "Backoff"
  /\ appState = "active"
  /\ queryToken = bgToken
  /\ IF elapsed < MaxBudgetUnits
     THEN /\ phase' = "Running"
          /\ attempt' = attempt + 1
          /\ rungIdx' = 1
          /\ openSockets' = 1
          /\ logStatus' = "pending"
     ELSE /\ phase' = "Failed"
          /\ openSockets' = 0
          /\ logStatus' = "failure"
          /\ UNCHANGED <<attempt, rungIdx>>
  /\ UNCHANGED <<appState, queryToken, bgToken, elapsed, staleSuccess>>

AppBackground ==
  /\ appState = "active"
  /\ bgToken < 2
  /\ appState' = "background"
  /\ bgToken' = bgToken + 1
  /\ IF phase \in {"Running", "Backoff"}
     THEN /\ phase' = "Cancelled"
          /\ openSockets' = 0
          /\ logStatus' = "cancelled"
     ELSE /\ UNCHANGED <<phase, openSockets, logStatus>>
  /\ UNCHANGED <<attempt, rungIdx, queryToken, elapsed, staleSuccess>>

AppForeground ==
  /\ appState = "background"
  /\ appState' = "active"
  /\ UNCHANGED <<phase, attempt, rungIdx, queryToken, bgToken, elapsed, openSockets, logStatus, staleSuccess>>

TerminalStutter ==
  /\ phase \in {"Succeeded", "Failed", "Cancelled"}
  /\ UNCHANGED vars

Next ==
  \/ Start
  \/ RungSucceed
  \/ RungFail
  \/ RungBudgetExhausted
  \/ BackoffDone
  \/ AppBackground
  \/ AppForeground
  \/ TerminalStutter

Spec ==
  Init /\ [][Next]_vars
    /\ WF_vars(RungSucceed)
    /\ WF_vars(RungFail)
    /\ WF_vars(RungBudgetExhausted)
    /\ WF_vars(BackoffDone)

NoStaleSuccessAfterBackground ==
  ~staleSuccess

NoWorkAfterBudgetExhausted ==
  elapsed = MaxBudgetUnits => phase \notin {"Running", "Backoff"}

ZeroOpenSocketsAtTerminal ==
  phase \in {"Idle", "Backoff", "Succeeded", "Failed", "Cancelled"} => openSockets = 0

LogStatusMatchesTerminalOutcome ==
  /\ (phase = "Succeeded" => logStatus = "success")
  /\ (phase = "Failed" => logStatus = "failure")
  /\ (phase = "Cancelled" => logStatus = "cancelled")
  /\ (phase = "Idle" => logStatus = "none")

BudgetExhaustedShortCircuits ==
  (phase = "Running" /\ elapsed = MaxBudgetUnits) => FALSE

EventualTermination ==
  phase = "Running" ~> phase \in {"Succeeded", "Failed", "Cancelled"}

====
