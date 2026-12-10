import type { HostBrowsePage, HostLinkBridge, HostLinkState, SetupBridge, SshQuestion } from '../shared/host-link';
import type { ProjectGraphAnswer, ProjectGraphRequest } from '../shared/project-graph-bridge';
import type { ProjectDraftView } from '../shared/project-draft';
import type { ChatSendContext, ProjectDiscussionRequest } from '../shared/bridge';
import { contextBridge, ipcRenderer, webFrame } from 'electron';
import type { HelpBridge, RemoteSetupScript } from '../shared/remote-setup';

import type {
  AbandonOutcome,
  AttemptAcknowledgement,
  BridgeChannel,
  StoredSessionProvider,
  CancelObservations,
  CancelOutcome,
  ChatSessionInfo,
  ConnectionStatus,
  ConversationExportResult,
  ConversationListing,
  ConversationSaveStatus,
  DspatchBridge,
  ChatLoopCancelOutcome,
  ChatLoopPrepareOutcome,
  ChatLoopReply,
  ChatLoopRunOutcome,
  ChatLoopRunRequest,
  AddLoopInstructionOutcome,
  AddLoopInstructionRequest,
  LoopInstructionEventPayload,
  SteerTurnOutcome,
  SteerTurnRequest,
  EditorLoopCancelOutcome,
  EditorLoopRunOutcome,
  EditorLoopRunRequest,
  EnvironmentInfo,
  LoopDefinitionChooseOutcome,
  LoopDefinitionListing,
  LoopGraphOpenOutcome,
  LoopGraphOpenRequest,
  LoopEditorWindowOutcome,
  GraphToEdit,
  BranchOutputWindowOutcome,
  GraphProposalsUpdate,
  LoopGraphSaveOutcome,
  LoopGraphSaveRequest,
  GraphSavedElsewhere,
  UnsavedDrawing,
  MenuCommand,
  ModelListing,
  RecentWorkspaces,
  WorkspaceOpenOutcome,
  WorkspaceOpenRequest,
  ProjectPickOutcome,
  RendererReady,
  ResolvedRoleEntry,
  RestoredConversation,
  RunStateReport,
  SampleCleanupOutcome,
  SampleProjectsView,
  ScriptedRunPlan,
  ScriptedRunReport,
  SessionContinuity,
  StartSessionRequest,
  StoredRunRecordEntry,
  TestFreshness,
  AgentCommandsReport,
  TestOutcome,
  TestRunRequest,
  TurnUsage,
  ReviewWindowCheckAnswer,
  ReviewWindowCheckRequest,
  EditorWindowCheckAnswer,
  EditorWindowCheckRequest,
  PairWindowCheckRequest,
  UiAgentEvent,
  WorkspaceReport,
  ProviderLoginStep,
} from '../shared/bridge';
import type { StepActivity } from '../shared/loop-activity';
import type { LiveOutputAddress } from '../shared/run-presentation';
import type { StepOutputAddress } from '../shared/step-output';
import type { RecordedRunLookup } from '../shared/run-inspection';
import type { LoopControlOutcome, LoopControlReport, LoopMode } from '../shared/loop-control';
import type { RoleReference } from '../shared/loop-graph';
import type { RunJournalEntry } from '../shared/loop-run';
import type { LiveRunAnnouncement, LoopRunEvent, RunView } from '../shared/loop-run-view';
import type { LoopRunAgentInfo, LoopRunAgentQuery } from '../shared/loop-run-agent-text';
import type { ModelClass } from '../shared/loop-graph';
import type { ModelClassSettings } from '../shared/bridge';
import type { DirectoryPage, FileView, WorkspaceView } from '../shared/workspace-folders';

// Sandboxed preload: only Electron modules may be imported as values.
// Channel names are therefore typed literals so misspellings are caught.
/*
 * This window's zoom, applied before the page runs (DSP-167). The main process keeps one level
 * per window identity (`main/window-zoom.ts`); asked here, synchronously, so the page is never
 * drawn at another size first. The channel name is written out because a sandboxed preload can
 * require no module of DSpatch's; `tests/window-zoom.test.ts` holds it to the shared constant.
 */
try {
  const level: unknown = ipcRenderer.sendSync('dspatch:window-zoom-level');
  // Normal size is left alone: a level set on a page that has not drawn yet kept a hidden
  // window's renderer from drawing its first frame on Linux (DSP-168).
  if (typeof level === 'number' && Number.isFinite(level) && level !== 0) {
    webFrame.setZoomLevel(level);
  }
} catch {
  // Normal size, as a page with no remembered level.
}

const GET_ENVIRONMENT: BridgeChannel = 'dspatch:get-environment';
const RENDERER_READY: BridgeChannel = 'dspatch:renderer-ready';
const GET_CONNECTION: BridgeChannel = 'dspatch:get-connection';
const SET_MODEL: BridgeChannel = 'dspatch:set-model';
const LIST_MODELS: BridgeChannel = 'dspatch:list-models';
const CHOOSE_AGENT: BridgeChannel = 'dspatch:choose-agent';
const MENU_COMMAND: BridgeChannel = 'dspatch:menu-command';
const PICK_PROJECT: BridgeChannel = 'dspatch:pick-project';
const LIST_RECENT_WORKSPACES: BridgeChannel = 'dspatch:list-recent-workspaces';
const REMOVE_FROM_RECENT: BridgeChannel = 'dspatch:remove-from-recent';
const OPEN_WORKSPACE: BridgeChannel = 'dspatch:open-workspace';
const SESSION_REPLACED: BridgeChannel = 'dspatch:session-replaced';
const LIST_SAMPLE_PROJECTS: BridgeChannel = 'dspatch:list-sample-projects';
const CLEAN_SAMPLE_PROJECTS: BridgeChannel = 'dspatch:clean-sample-projects';
const LIST_CONVERSATIONS: BridgeChannel = 'dspatch:list-conversations';
const CONVERSATION_SAVE_STATUS: BridgeChannel = 'dspatch:conversation-save-status';
const RESUME_CONVERSATION: BridgeChannel = 'dspatch:resume-conversation';
const EXPORT_CONVERSATION: BridgeChannel = 'dspatch:export-conversation';
const REVEAL_CONVERSATION: BridgeChannel = 'dspatch:reveal-conversation';
const START_SESSION: BridgeChannel = 'dspatch:start-session';
const DISCARD_PENDING_RECAP: BridgeChannel = 'dspatch:discard-pending-recap';
const COPY_TEXT: BridgeChannel = 'dspatch:copy-text';
const SEND_PROMPT: BridgeChannel = 'dspatch:send-prompt';
const CANCEL_RUN: BridgeChannel = 'dspatch:cancel-run';
const ABANDON_SEND: BridgeChannel = 'dspatch:abandon-send';
const CANCEL_OBSERVATIONS: BridgeChannel = 'dspatch:cancel-observations';
const RUN_STATE: BridgeChannel = 'dspatch:run-state';
const RUN_TEST: BridgeChannel = 'dspatch:run-test';
const STOP_TEST: BridgeChannel = 'dspatch:stop-test';
const TEST_FRESHNESS: BridgeChannel = 'dspatch:test-freshness';
const AGENT_COMMANDS: BridgeChannel = 'dspatch:agent-commands';
const WORKSPACE_CHANGES: BridgeChannel = 'dspatch:workspace-changes';
const TURN_USAGE: BridgeChannel = 'dspatch:turn-usage';
const AGENT_EVENT: BridgeChannel = 'dspatch:agent-event';
const GET_SCRIPTED_RUN: BridgeChannel = 'dspatch:get-scripted-run';
const SCRIPTED_RUN_REPORT: BridgeChannel = 'dspatch:scripted-run-report';
const PRESS_MENU_ITEM: BridgeChannel = 'dspatch:press-menu-item';
const CAPTURE_WINDOW: BridgeChannel = 'dspatch:capture-window';
const SET_WINDOW_WIDTH: BridgeChannel = 'dspatch:set-window-width';
const EMULATE_REDUCED_MOTION: BridgeChannel = 'dspatch:emulate-reduced-motion';
const OPEN_LOOP_GRAPH: BridgeChannel = 'dspatch:open-loop-graph';
const SAVE_LOOP_GRAPH: BridgeChannel = 'dspatch:save-loop-graph';
const RESOLVE_LOOP_ROLES: BridgeChannel = 'dspatch:resolve-loop-roles';
const REVEAL_ROLE_SOURCE: BridgeChannel = 'dspatch:reveal-role-source';
const OPEN_LOOP_EDITOR: BridgeChannel = 'dspatch:open-loop-editor';
const GRAPH_PROPOSALS: BridgeChannel = 'dspatch:graph-proposals';
const PROJECT_DRAFT: BridgeChannel = 'dspatch:project-draft';
const DISCUSS_PROJECT_INSTRUCTIONS: BridgeChannel = 'dspatch:discuss-project-instructions';
const PROJECT_DISCUSSION: BridgeChannel = 'dspatch:project-discussion';
const OPEN_BRANCH_OUTPUT: BridgeChannel = 'dspatch:open-branch-output';
const OPEN_REVIEW: BridgeChannel = 'dspatch:open-review';
const OPEN_EXAMPLE_REVIEW: BridgeChannel = 'dspatch:open-example-review';
const CHECK_REVIEW_WINDOWS: BridgeChannel = 'dspatch:check-review-windows';
const CHECK_EDITOR_WINDOW: BridgeChannel = 'dspatch:check-editor-window';
const CHECK_PAIR_WINDOWS: BridgeChannel = 'dspatch:check-pair-windows';
const START_EDITOR_LOOP_RUN: BridgeChannel = 'dspatch:start-editor-loop-run';
const CANCEL_EDITOR_LOOP_RUN: BridgeChannel = 'dspatch:cancel-editor-loop-run';
const LOOP_RUN_EVENT: BridgeChannel = 'dspatch:loop-run-event';
const CURRENT_LOOP_RUN: BridgeChannel = 'dspatch:current-loop-run';
const CURRENT_LOOP_RUN_VIEW: BridgeChannel = 'dspatch:current-loop-run-view';
const STEP_OUTPUT_RUN_VIEW: BridgeChannel = 'dspatch:step-output-run-view';
const LATEST_RECORDED_RUN: BridgeChannel = 'dspatch:latest-recorded-run';
const READ_LOOP_RUN_AGENT: BridgeChannel = 'dspatch:read-loop-run-agent';
const READ_MODEL_CLASSES: BridgeChannel = 'dspatch:read-model-classes';
const SET_MODEL_CLASS: BridgeChannel = 'dspatch:set-model-class';
const START_CHAT_LOOP_RUN: BridgeChannel = 'dspatch:start-chat-loop-run';
const CANCEL_CHAT_LOOP_RUN: BridgeChannel = 'dspatch:cancel-chat-loop-run';
const CHAT_LOOP_JOURNAL: BridgeChannel = 'dspatch:chat-loop-journal';
const CHAT_LOOP_REPLY: BridgeChannel = 'dspatch:chat-loop-reply';
const CHAT_LOOP_ACTIVITY: BridgeChannel = 'dspatch:chat-loop-activity';
const PREPARE_CHAT_LOOP: BridgeChannel = 'dspatch:prepare-chat-loop';
const LIST_LOOP_DEFINITIONS: BridgeChannel = 'dspatch:list-loop-definitions';
const PROJECT_GRAPH: BridgeChannel = 'dspatch:project-graph';
const PICK_PROJECT_DOCUMENT: BridgeChannel = 'dspatch:pick-project-document';
const CHOOSE_LOOP_DEFINITION: BridgeChannel = 'dspatch:choose-loop-definition';
const TAKE_GRAPH_TO_EDIT: BridgeChannel = 'dspatch:take-graph-to-edit';
const GRAPH_TO_EDIT: BridgeChannel = 'dspatch:graph-to-edit';
const NOTE_UNSAVED_DRAWING: BridgeChannel = 'dspatch:note-unsaved-drawing';
const GRAPH_SAVED_ELSEWHERE: BridgeChannel = 'dspatch:graph-saved-elsewhere';
const ADD_LOOP_INSTRUCTION: BridgeChannel = 'dspatch:add-loop-instruction';
const STEER_TURN: BridgeChannel = 'dspatch:steer-turn';
const LOOP_INSTRUCTION_EVENT: BridgeChannel = 'dspatch:loop-instruction-event';
const LIST_RUN_RECORDS: BridgeChannel = 'dspatch:list-run-records';
const LOOP_CONTROL: BridgeChannel = 'dspatch:loop-control';
const READ_LOOP_CONTROL: BridgeChannel = 'dspatch:read-loop-control';
const REQUEST_LOOP_PAUSE: BridgeChannel = 'dspatch:request-loop-pause';
const CONTINUE_LOOP: BridgeChannel = 'dspatch:continue-loop';
const ANSWER_LOOP_HANDOFF: BridgeChannel = 'dspatch:answer-loop-handoff';
const SET_LOOP_MODE: BridgeChannel = 'dspatch:set-loop-mode';
const WORKSPACE_FOLDERS: BridgeChannel = 'dspatch:workspace-folders';
const WORKSPACE_FOLDERS_CHANGED: BridgeChannel = 'dspatch:workspace-folders-changed';
const ADD_WORKSPACE_FOLDER: BridgeChannel = 'dspatch:add-workspace-folder';
const REMOVE_WORKSPACE_FOLDER: BridgeChannel = 'dspatch:remove-workspace-folder';
const OPEN_WORKSPACE_FILE: BridgeChannel = 'dspatch:open-workspace-file';
const SAVE_WORKSPACE_FILE: BridgeChannel = 'dspatch:save-workspace-file';
const READ_WORKSPACE_DIRECTORY: BridgeChannel = 'dspatch:read-workspace-directory';
const READ_WORKSPACE_FILE: BridgeChannel = 'dspatch:read-workspace-file';

const bridge: DspatchBridge = {
  getEnvironment: () =>
    ipcRenderer.invoke(GET_ENVIRONMENT) as Promise<EnvironmentInfo>,
  reportReady: (ready: RendererReady) => {
    ipcRenderer.send(RENDERER_READY, ready);
  },

  getConnection: () =>
    ipcRenderer.invoke(GET_CONNECTION) as Promise<ConnectionStatus>,
  setRequestedModel: (modelId: string) =>
    ipcRenderer.invoke(SET_MODEL, modelId) as Promise<string>,
  listModels: (provider: StoredSessionProvider) =>
    ipcRenderer.invoke(LIST_MODELS, provider) as Promise<ModelListing>,
  chooseAgent: (provider: StoredSessionProvider) =>
    ipcRenderer.invoke(CHOOSE_AGENT, provider) as Promise<StoredSessionProvider | null>,
  readLoopRunAgent: (query: LoopRunAgentQuery) =>
    ipcRenderer.invoke(READ_LOOP_RUN_AGENT, query) as Promise<LoopRunAgentInfo>,
  readModelClasses: () => ipcRenderer.invoke(READ_MODEL_CLASSES) as Promise<ModelClassSettings>,
  setModelClass: (provider: StoredSessionProvider, modelClass: ModelClass, model: string | null) =>
    ipcRenderer.invoke(SET_MODEL_CLASS, provider, modelClass, model) as Promise<ModelClassSettings>,
  onMenuCommand: (listener: (command: MenuCommand) => void) => {
    const handler = (_event: unknown, payload: MenuCommand): void => {
      listener(payload);
    };
    ipcRenderer.on(MENU_COMMAND, handler);
    return () => {
      ipcRenderer.removeListener(MENU_COMMAND, handler);
    };
  },
  pickProjectFolder: () =>
    ipcRenderer.invoke(PICK_PROJECT) as Promise<ProjectPickOutcome>,
  listRecentWorkspaces: () => ipcRenderer.invoke(LIST_RECENT_WORKSPACES) as Promise<RecentWorkspaces>,
  removeFromRecent: (workspaceIds: readonly string[]) =>
    ipcRenderer.invoke(REMOVE_FROM_RECENT, workspaceIds) as Promise<RecentWorkspaces>,
  openWorkspace: (request: WorkspaceOpenRequest) =>
    ipcRenderer.invoke(OPEN_WORKSPACE, request) as Promise<WorkspaceOpenOutcome>,
  onSessionReplaced: (listener: (opened: WorkspaceOpenOutcome) => void) => {
    const handler = (_event: unknown, payload: WorkspaceOpenOutcome): void => {
      listener(payload);
    };
    ipcRenderer.on(SESSION_REPLACED, handler);
    return () => {
      ipcRenderer.removeListener(SESSION_REPLACED, handler);
    };
  },
  listSampleProjects: () =>
    ipcRenderer.invoke(LIST_SAMPLE_PROJECTS) as Promise<SampleProjectsView>,
  cleanUpSampleProjects: (paths: readonly string[]) =>
    ipcRenderer.invoke(CLEAN_SAMPLE_PROJECTS, paths) as Promise<SampleCleanupOutcome>,
  listConversations: () =>
    ipcRenderer.invoke(LIST_CONVERSATIONS) as Promise<ConversationListing>,
  conversationSaveStatus: () =>
    ipcRenderer.invoke(CONVERSATION_SAVE_STATUS) as Promise<ConversationSaveStatus>,
  resumeConversation: (conversationId: string) =>
    ipcRenderer.invoke(RESUME_CONVERSATION, conversationId) as Promise<RestoredConversation>,
  exportConversation: (conversationId: string) =>
    ipcRenderer.invoke(EXPORT_CONVERSATION, conversationId) as Promise<ConversationExportResult>,
  revealConversationFile: (conversationId: string) =>
    ipcRenderer.invoke(REVEAL_CONVERSATION, conversationId) as Promise<{
      readonly revealed: boolean;
      readonly note: string;
    }>,
  startChatSession: (request: StartSessionRequest) =>
    ipcRenderer.invoke(START_SESSION, request) as Promise<ChatSessionInfo>,
  discardPendingRecap: (which?: 'resend' | 'loop-recap') =>
    ipcRenderer.invoke(DISCARD_PENDING_RECAP, which) as Promise<SessionContinuity>,
  copyText: (text: string) => ipcRenderer.invoke(COPY_TEXT, text) as Promise<void>,
  sendPrompt: (text: string, acknowledgedAttemptIds?: readonly AttemptAcknowledgement[], context?: ChatSendContext) =>
    ipcRenderer.invoke(SEND_PROMPT, text, acknowledgedAttemptIds, context) as Promise<{
      readonly dspatchRunId: string;
    }>,
  cancelRun: () => ipcRenderer.invoke(CANCEL_RUN) as Promise<CancelOutcome>,
  abandonSend: () => ipcRenderer.invoke(ABANDON_SEND) as Promise<AbandonOutcome>,
  getCancelObservations: () =>
    ipcRenderer.invoke(CANCEL_OBSERVATIONS) as Promise<CancelObservations>,
  getRunState: () => ipcRenderer.invoke(RUN_STATE) as Promise<RunStateReport>,
  runWorkspaceTest: (request: TestRunRequest) =>
    ipcRenderer.invoke(RUN_TEST, request) as Promise<TestOutcome>,
  stopWorkspaceTest: () =>
    ipcRenderer.invoke(STOP_TEST) as Promise<{
      readonly stopped: boolean;
      readonly note: string;
    }>,
  getTestFreshness: () => ipcRenderer.invoke(TEST_FRESHNESS) as Promise<TestFreshness>,
  getAgentCommands: () => ipcRenderer.invoke(AGENT_COMMANDS) as Promise<AgentCommandsReport>,
  getWorkspaceChanges: () =>
    ipcRenderer.invoke(WORKSPACE_CHANGES) as Promise<WorkspaceReport>,
  getTurnUsage: (dspatchRunId: string) =>
    ipcRenderer.invoke(TURN_USAGE, dspatchRunId) as Promise<TurnUsage>,

  // The listener is wrapped rather than passed through: `ipcRenderer` hands its
  // own event object to the first parameter, and that object must not reach the
  // renderer. Only the payload does.
  onAgentEvent: (listener: (event: UiAgentEvent) => void) => {
    const handler = (_event: unknown, payload: UiAgentEvent): void => {
      listener(payload);
    };
    ipcRenderer.on(AGENT_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(AGENT_EVENT, handler);
    };
  },

  getScriptedRun: () =>
    ipcRenderer.invoke(GET_SCRIPTED_RUN) as Promise<ScriptedRunPlan | null>,
  reportScriptedRun: (report: ScriptedRunReport) => {
    ipcRenderer.send(SCRIPTED_RUN_REPORT, report);
  },
  pressMenuItem: (command: MenuCommand) =>
    ipcRenderer.invoke(PRESS_MENU_ITEM, command) as Promise<boolean>,
  captureWindow: (label: string) =>
    ipcRenderer.invoke(CAPTURE_WINDOW, label) as Promise<boolean>,
  setWindowWidth: (width: number, height?: number) =>
    ipcRenderer.invoke(SET_WINDOW_WIDTH, width, height) as Promise<number>,
  emulateReducedMotion: (reduce: boolean) =>
    ipcRenderer.invoke(EMULATE_REDUCED_MOTION, reduce) as Promise<boolean>,

  openLoopGraph: (request: LoopGraphOpenRequest) =>
    ipcRenderer.invoke(OPEN_LOOP_GRAPH, request) as Promise<LoopGraphOpenOutcome>,
  saveLoopGraph: (request: LoopGraphSaveRequest) =>
    ipcRenderer.invoke(SAVE_LOOP_GRAPH, request) as Promise<LoopGraphSaveOutcome>,
  resolveLoopRoles: (references: readonly RoleReference[]) =>
    ipcRenderer.invoke(RESOLVE_LOOP_ROLES, references) as Promise<readonly ResolvedRoleEntry[]>,
  revealRoleSource: (request: { readonly root: string; readonly path: string }) =>
    ipcRenderer.invoke(REVEAL_ROLE_SOURCE, request) as Promise<{
      readonly revealed: boolean;
      readonly note: string;
    }>,
  startEditorLoopRun: (request: EditorLoopRunRequest) =>
    ipcRenderer.invoke(START_EDITOR_LOOP_RUN, request) as Promise<EditorLoopRunOutcome>,
  cancelEditorLoopRun: () =>
    ipcRenderer.invoke(CANCEL_EDITOR_LOOP_RUN) as Promise<EditorLoopCancelOutcome>,
  openLoopEditor: (file?: GraphToEdit) =>
    ipcRenderer.invoke(OPEN_LOOP_EDITOR, file) as Promise<LoopEditorWindowOutcome>,
  onGraphProposals: (listener: (update: GraphProposalsUpdate) => void) => {
    const handler = (_event: unknown, payload: GraphProposalsUpdate): void => {
      listener(payload);
    };
    ipcRenderer.on(GRAPH_PROPOSALS, handler);
    return () => {
      ipcRenderer.removeListener(GRAPH_PROPOSALS, handler);
    };
  },
  openBranchOutput: (address: LiveOutputAddress) =>
    ipcRenderer.invoke(OPEN_BRANCH_OUTPUT, address) as Promise<BranchOutputWindowOutcome>,
  openStepOutput: (address: StepOutputAddress) =>
    ipcRenderer.invoke(OPEN_BRANCH_OUTPUT, address) as Promise<BranchOutputWindowOutcome>,
  openReview: () => ipcRenderer.invoke(OPEN_REVIEW) as Promise<LoopEditorWindowOutcome>,
  openExampleReview: () => ipcRenderer.invoke(OPEN_EXAMPLE_REVIEW) as Promise<LoopEditorWindowOutcome>,
  reviewWindowCheck: (request: ReviewWindowCheckRequest) =>
    ipcRenderer.invoke(CHECK_REVIEW_WINDOWS, request) as Promise<ReviewWindowCheckAnswer>,
  editorWindowCheck: (request: EditorWindowCheckRequest) =>
    ipcRenderer.invoke(CHECK_EDITOR_WINDOW, request) as Promise<EditorWindowCheckAnswer>,
  pairWindowCheck: (request: PairWindowCheckRequest) =>
    ipcRenderer.invoke(CHECK_PAIR_WINDOWS, request) as Promise<EditorWindowCheckAnswer>,
  onLoopRunEvent: (listener: (event: LoopRunEvent) => void) => {
    const handler = (_event: unknown, payload: LoopRunEvent): void => {
      listener(payload);
    };
    ipcRenderer.on(LOOP_RUN_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(LOOP_RUN_EVENT, handler);
    };
  },
  currentLoopRun: () =>
    ipcRenderer.invoke(CURRENT_LOOP_RUN) as Promise<LiveRunAnnouncement | null>,
  currentLoopRunView: () =>
    ipcRenderer.invoke(CURRENT_LOOP_RUN_VIEW) as Promise<RunView | null>,
  stepOutputRunView: (runId: string) =>
    ipcRenderer.invoke(STEP_OUTPUT_RUN_VIEW, runId) as Promise<RunView | null>,
  latestRecordedRun: (graphPath: string) =>
    ipcRenderer.invoke(LATEST_RECORDED_RUN, graphPath) as Promise<RecordedRunLookup>,
  startChatLoopRun: (request: ChatLoopRunRequest) =>
    ipcRenderer.invoke(START_CHAT_LOOP_RUN, request) as Promise<ChatLoopRunOutcome>,
  cancelChatLoopRun: () =>
    ipcRenderer.invoke(CANCEL_CHAT_LOOP_RUN) as Promise<ChatLoopCancelOutcome>,
  onChatLoopJournal: (listener: (entry: RunJournalEntry) => void) => {
    const handler = (_event: unknown, payload: RunJournalEntry): void => {
      listener(payload);
    };
    ipcRenderer.on(CHAT_LOOP_JOURNAL, handler);
    return () => {
      ipcRenderer.removeListener(CHAT_LOOP_JOURNAL, handler);
    };
  },
  onChatLoopReply: (listener: (reply: ChatLoopReply) => void) => {
    const handler = (_event: unknown, payload: ChatLoopReply): void => {
      listener(payload);
    };
    ipcRenderer.on(CHAT_LOOP_REPLY, handler);
    return () => {
      ipcRenderer.removeListener(CHAT_LOOP_REPLY, handler);
    };
  },
  onChatLoopActivity: (listener: (activity: StepActivity) => void) => {
    const handler = (_event: unknown, payload: StepActivity): void => {
      listener(payload);
    };
    ipcRenderer.on(CHAT_LOOP_ACTIVITY, handler);
    return () => {
      ipcRenderer.removeListener(CHAT_LOOP_ACTIVITY, handler);
    };
  },
  prepareChatLoop: (chosen: boolean, definitionKey: string | null) =>
    ipcRenderer.invoke(PREPARE_CHAT_LOOP, chosen, definitionKey) as Promise<ChatLoopPrepareOutcome>,
  listLoopDefinitions: () =>
    ipcRenderer.invoke(LIST_LOOP_DEFINITIONS) as Promise<LoopDefinitionListing>,
  projectGraph: (request: ProjectGraphRequest) => ipcRenderer.invoke(PROJECT_GRAPH, request) as Promise<ProjectGraphAnswer>,
  pickProjectDocument: (repository: string) =>
    ipcRenderer.invoke(PICK_PROJECT_DOCUMENT, repository) as Promise<{ readonly path: string; readonly external: boolean } | null>,
  onProjectDraft: (listener: (view: ProjectDraftView) => void) => {
    const handler = (_event: unknown, payload: ProjectDraftView): void => listener(payload);
    ipcRenderer.on(PROJECT_DRAFT, handler);
    return () => {
      ipcRenderer.removeListener(PROJECT_DRAFT, handler);
    };
  },
  discussProjectInstructions: (request: ProjectDiscussionRequest) => ipcRenderer.invoke(DISCUSS_PROJECT_INSTRUCTIONS, request) as Promise<void>,
  onProjectDiscussion: (listener: (request: ProjectDiscussionRequest) => void) => {
    const handler = (_event: unknown, payload: ProjectDiscussionRequest): void => listener(payload);
    ipcRenderer.on(PROJECT_DISCUSSION, handler);
    return () => {
      ipcRenderer.removeListener(PROJECT_DISCUSSION, handler);
    };
  },
  chooseLoopDefinition: (definitionPath: string | null) =>
    ipcRenderer.invoke(
      CHOOSE_LOOP_DEFINITION,
      definitionPath,
    ) as Promise<LoopDefinitionChooseOutcome>,
  takeGraphToEdit: () => ipcRenderer.invoke(TAKE_GRAPH_TO_EDIT) as Promise<GraphToEdit | null>,
  onGraphToEdit: (listener: () => void) => {
    const handler = (): void => {
      listener();
    };
    ipcRenderer.on(GRAPH_TO_EDIT, handler);
    return () => {
      ipcRenderer.removeListener(GRAPH_TO_EDIT, handler);
    };
  },
  noteUnsavedDrawing: (drawing: UnsavedDrawing | null) =>
    ipcRenderer.invoke(NOTE_UNSAVED_DRAWING, drawing) as Promise<void>,
  onGraphSavedElsewhere: (listener: (saved: GraphSavedElsewhere) => void) => {
    const handler = (_event: unknown, payload: GraphSavedElsewhere): void => {
      listener(payload);
    };
    ipcRenderer.on(GRAPH_SAVED_ELSEWHERE, handler);
    return () => {
      ipcRenderer.removeListener(GRAPH_SAVED_ELSEWHERE, handler);
    };
  },
  steerTurn: (request: SteerTurnRequest) =>
    ipcRenderer.invoke(STEER_TURN, request) as Promise<SteerTurnOutcome>,
  addLoopInstruction: (request: AddLoopInstructionRequest) =>
    ipcRenderer.invoke(ADD_LOOP_INSTRUCTION, request) as Promise<AddLoopInstructionOutcome>,
  onLoopInstruction: (listener: (event: LoopInstructionEventPayload) => void) => {
    const handler = (_event: unknown, payload: LoopInstructionEventPayload): void => {
      listener(payload);
    };
    ipcRenderer.on(LOOP_INSTRUCTION_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(LOOP_INSTRUCTION_EVENT, handler);
    };
  },
  listRunRecords: (conversationId: string) =>
    ipcRenderer.invoke(LIST_RUN_RECORDS, conversationId) as Promise<
      readonly StoredRunRecordEntry[]
    >,
  requestLoopPause: () => ipcRenderer.invoke(REQUEST_LOOP_PAUSE) as Promise<LoopControlOutcome>,
  continueLoop: () => ipcRenderer.invoke(CONTINUE_LOOP) as Promise<LoopControlOutcome>,
  answerLoopHandoff: (answer) => ipcRenderer.invoke(ANSWER_LOOP_HANDOFF, answer) as Promise<LoopControlOutcome>,
  setLoopMode: (mode: LoopMode) =>
    ipcRenderer.invoke(SET_LOOP_MODE, mode) as Promise<LoopControlOutcome>,
  loopControl: () => ipcRenderer.invoke(READ_LOOP_CONTROL) as Promise<LoopControlReport>,
  onLoopControl: (listener: (report: LoopControlReport) => void) => {
    const handler = (_event: unknown, payload: LoopControlReport): void => {
      listener(payload);
    };
    ipcRenderer.on(LOOP_CONTROL, handler);
    return () => {
      ipcRenderer.removeListener(LOOP_CONTROL, handler);
    };
  },

  workspaceFolders: () => ipcRenderer.invoke(WORKSPACE_FOLDERS) as Promise<WorkspaceView>,
  onWorkspaceFolders: (listener: (view: WorkspaceView) => void) => {
    const handler = (_event: unknown, payload: WorkspaceView): void => {
      listener(payload);
    };
    ipcRenderer.on(WORKSPACE_FOLDERS_CHANGED, handler);
    return () => {
      ipcRenderer.removeListener(WORKSPACE_FOLDERS_CHANGED, handler);
    };
  },
  addFolderToWorkspace: (folderPath?: string) =>
    ipcRenderer.invoke(ADD_WORKSPACE_FOLDER, folderPath ?? null) as Promise<WorkspaceView>,
  removeFolderFromWorkspace: (folderPath: string) =>
    ipcRenderer.invoke(REMOVE_WORKSPACE_FOLDER, folderPath) as Promise<WorkspaceView>,
  openWorkspaceFile: (filePath?: string) =>
    ipcRenderer.invoke(OPEN_WORKSPACE_FILE, filePath ?? null) as Promise<WorkspaceView>,
  saveWorkspaceFile: (filePath?: string) =>
    ipcRenderer.invoke(SAVE_WORKSPACE_FILE, filePath ?? null) as Promise<WorkspaceView>,
  readWorkspaceDirectory: (dirPath: string) =>
    ipcRenderer.invoke(READ_WORKSPACE_DIRECTORY, dirPath) as Promise<DirectoryPage>,
  readWorkspaceFile: (filePath: string) =>
    ipcRenderer.invoke(READ_WORKSPACE_FILE, filePath) as Promise<FileView>,
};

// The renderer has no Node access and no other Electron access.
contextBridge.exposeInMainWorld('dspatch', bridge);

function listen<T>(channel: string): (listener: (value: T) => void) => () => void {
  return (listener) => {
    const handler = (_event: unknown, value: T): void => {
      listener(value);
    };
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.removeListener(channel, handler);
    };
  };
}

contextBridge.exposeInMainWorld('dspatchSetup', {
  sshConnect: (target: string) => ipcRenderer.invoke('dspatch:ssh-connect', target) as Promise<string>,
  sshCancel: () => ipcRenderer.invoke('dspatch:ssh-cancel') as Promise<void>,
  sshRecent: () => ipcRenderer.invoke('dspatch:ssh-recent') as Promise<readonly string[]>,
  takeRemoteFormRequest: () => ipcRenderer.invoke('dspatch:take-remote-form') as Promise<boolean>,
  sshAnswer: (id: number, answer: string | null) => {
    ipcRenderer.send('dspatch:ssh-answer', id, answer);
  },
  onSshStatus: listen<string>('dspatch:ssh-status'),
  onSshQuestion: listen<SshQuestion>('dspatch:ssh-question'),
  providerCall: <T,>(method: string, argument?: unknown) => ipcRenderer.invoke('dspatch:provider-call', method, argument) as Promise<T>,
  onProviderStep: listen<{ readonly tool: 'claude' | 'copilot'; readonly step: ProviderLoginStep }>('dspatch:provider-step'),
  openLink: (url: string) => ipcRenderer.invoke('dspatch:open-link', url) as Promise<void>,
} satisfies SetupBridge);

contextBridge.exposeInMainWorld('dspatchHost', {
  state: () => ipcRenderer.invoke('dspatch:host-link-state') as Promise<HostLinkState>,
  onState: (listener: (state: HostLinkState) => void) => {
    const handler = (_event: unknown, state: HostLinkState): void => {
      listener(state);
    };
    ipcRenderer.on('dspatch:host-link', handler);
    return () => {
      ipcRenderer.removeListener('dspatch:host-link', handler);
    };
  },
  retry: () => {
    ipcRenderer.send('dspatch:host-link-retry');
  },
  connect: (address: string, token: string) => ipcRenderer.invoke('dspatch:remote-connect', address, token) as Promise<string>,
  leave: () => {
    ipcRenderer.send('dspatch:remote-leave');
  },
  useHere: () => {
    ipcRenderer.send('dspatch:use-here');
  },
  browse: (folder: string | null) => ipcRenderer.invoke('dspatch:host-browse', folder) as Promise<HostBrowsePage>,
  browseDone: (chosen: string | null) => {
    ipcRenderer.send('dspatch:host-browse-done', chosen);
  },
  openLink: (url: string) => ipcRenderer.invoke('dspatch:open-link', url) as Promise<void>,
} satisfies HostLinkBridge);

// A sandboxed preload loads no module of DSpatch's: SAVE_REMOTE_SETUP_CHANNEL in shared/remote-setup.ts.
contextBridge.exposeInMainWorld('dspatchHelp', {
  saveRemoteSetupScript: (which: RemoteSetupScript) => ipcRenderer.invoke('dspatch:help-save-remote-setup', which) as Promise<string>,
} satisfies HelpBridge);
