// @generated from the MSP stable schema and protocol sources; do not edit by hand.

mod catch_all;

/// A grantable capability name. Open: the experimental-only `rawLog` entry
/// joins the stable domain as an additive open-enum extension when it graduates
/// — closed would make that a retype.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum CapabilityName {
    /// `session/userShell`.
    UserShell,
    /// Native MCP definitions supplied at session construction.
    SessionMcp,
    /// The opt-in `session/listChanged` row change stream: granted-by-default
    /// delivery preference — the stream is emitted only on connections holding
    /// this grant.
    SessionListStream,
    /// First-party feedback submission through the host: the host-policy gate
    /// for `feedback/submit` — granted at `initialize` only when feedback is
    /// allowed on the install, never by client identity.
    Feedback,
    /// Settings-driven computer-use setup: the gate for `computerUseSetup/*` —
    /// granted at `initialize` only when computer use is offered on this host.
    ComputerUseSetup,
    /// Computer-use setup with no chat: `computerUseSetup/read` and `/start`
    /// without `sessionId`, `computerUseSetup/check`, and the host's
    /// `computerUseSetup/changed` — granted at `initialize` only when computer
    /// use is offered and the host composes host setup.
    ComputerUseHostSetup,
    /// Whether this host can rename sessions: granted on request where the
    /// session-name store exists (macOS, Linux; not the ephemeral profile),
    /// never on Windows. Advisory: `session/rename` is not gated by it.
    SessionRename,
    /// Cross-session peer messaging and admission: the one gate for `peer/*`
    /// and `admission/*` — granted at `initialize` iff the host serves the
    /// plane (unix platform with registry access over a spawner-is-client or
    /// same-user transport), refused on beyond-same-user transports.
    /// Experimental-tier only: the per-variant stability strips it from the
    /// stable render, like `rawLog` below.
    PeerMessaging,
    /// The raw-log altitude: the `log/*` record methods and `projection/*`; the
    /// `log/physical*` export has its own `rawLogPhysical` grant.
    /// Experimental-tier only: granted solely on connections that opted into
    /// `experimentalApi`; a v1 host never grants it as a stable surface. The
    /// per-variant stability strips it from the stable render, so the stable
    /// bundle names it only in reserved tables.
    RawLog,
    /// The physical export: `log/physicalSubscribe`, `log/physicalFiles`,
    /// `log/physicalUnsubscribe`. Experimental-tier only and independent of
    /// `rawLog`: either can be withheld alone.
    RawLogPhysical,
    /// The experimental `journal/*` surface: lets a client act as the
    /// durable store for the host's session journal. Experimental tier
    /// only, behind `experimentalApi`; not granted by default.
    Journal,
    /// The socket daemon's vacate contract, revision 1: a client that requests
    /// it re-resumes its sessions on the canonical socket after `vacated`, and
    /// a granted connection counts as one that follows a vacate.
    /// Experimental-tier only, because the contract's own words are; only the
    /// socket daemon acts on it. A later revision of the contract takes a new
    /// name.
    DaemonVacate,
    /// The serve process's launcher context in `InitializeResult`: a client
    /// that requests it is told the invocation id and context the launcher
    /// started this process with. Experimental-tier only; gates no method.
    LaunchContext,
    /// The hook runs in flight on a session: a connection that holds it and is
    /// attached to the session's view is sent `session/runningHooksChanged`.
    /// Experimental-tier only; granted only by the hosts its contract names,
    /// never by one composed for an embedded TUI; gates no method.
    RunningHooks,
    /// The calls of a TUI plugin's `reply` view tools: a connection that holds
    /// it and is attached to the view of the call's session or of its root
    /// session is sent `plugin/replyCallStarted` and `plugin/replyCallEnded`.
    /// Experimental-tier only; granted only by a host of a Meta-internal build
    /// with the `tui_plugins` gate on, never by one composed for an embedded
    /// TUI; gates no method.
    PluginReplyCalls,
    /// The Computer Use live view: the
    /// gate for `computerUse/preview/subscribe` and `/unsubscribe`, and the
    /// one grant that receives `computerUse/activity` and
    /// `computerUse/preview/frame`. Experimental-tier only; granted only to
    /// the stdio connection of a `muse serve` process (the client that
    /// spawned it) on a host that offers computer use, never on a socket, to
    /// a bridged peer or to the terminal app's own connection.
    ComputerUseLiveView,
    /// The Skill Provider: named only as `-32010`'s `data.capability` when a
    /// connection without the effective `initialize` member `skillProvider`
    /// sends `skillProvider/updated`. Never granted through
    /// `requestedCapabilities`: the client declares it in
    /// `capabilities.skillProvider` instead, so it is in no grantable list.
    SkillProvider,
    /// The session MCP call policy: a host that grants it applies the
    /// `config.mcpServers.<name>` members `toolTimeoutSec`, `automaticYield`,
    /// `automaticYieldAfterSec` and `tools`, and a client sends them only when
    /// it holds the grant. Experimental-tier only: granted to an
    /// `experimentalApi` connection by a host that composes session MCP
    /// servers.
    SessionMcpCallPolicy,
    /// The host's occasional feedback ask: a connection that holds it and is
    /// attached to a root session's view may be sent `feedback/solicited` for
    /// that session. Experimental-tier only; granted only by a host whose
    /// solicitation lane is bound and whose effective settings leave feedback
    /// enabled; gates no method. Distinct from `feedback`, which gates
    /// `feedback/submit`.
    FeedbackSolicitation,
    /// The bundled skill packages a session's frozen plugin cut admitted: the
    /// gate for `bundledSkills/list` and `bundledSkills/readFile`.
    /// Experimental-tier only; granted only to an `experimentalApi` connection
    /// on a host whose composition binds the source, so an absent grant means
    /// the client shouldn't call.
    BundledSkills,
    /// A session's hook diagnostics: a connection that holds it and is attached
    /// to the session's view is sent `session/hookDiagnostic` for a selector
    /// the host couldn't evaluate and for an async hook that failed unseen.
    /// Experimental-tier only; granted only where the host bound the diagnostic
    /// lane, never by one composed for an embedded TUI, which already holds the
    /// channel in process; gates no method.
    HookDiagnostics,
    /// A value from a newer host, kept verbatim so an older client decodes the
    /// rest of the message. Never construct it with a known word.
    Unknown(String),
}
