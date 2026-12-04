import { create } from 'zustand';
import type { UnitSystem, UserProfile } from '../types/engineering';

export type WorkspaceTab =
  | 'overview'
  | 'diagrams'
  | 'cad'
  | 'calculations'
  | 'simulations'
  | 'bim'
  | 'manufacturing'
  | 'research'
  | 'revisions'
  | 'standards'
  | 'assistant'
  | 'plugins'
  | 'admin';

export type DisciplinePreset = 'all' | 'mechanical' | 'structural' | 'product';

export type ViewportOverlayMode =
  | 'pbr'
  | 'von_mises'
  | 'displacement'
  | 'temperature'
  | 'cfd_velocity'
  | 'collision';

export type CameraPreset = 'iso' | 'front' | 'top' | 'side';

interface LiveJobState {
  jobId: string;
  projectId: string;
  status: string;
  progress: number;
  step: string;
  provenance: string;
}

interface WorkspaceState {
  authToken: string | null;
  currentUser: UserProfile | null;
  adminClaimed: boolean;
  authModalOpen: boolean;
  newProjectModalOpen: boolean;

  selectedProjectId: string | null;
  activeTab: WorkspaceTab;
  disciplinePreset: DisciplinePreset;
  unitSystem: UnitSystem;

  // 3D CAD Viewport state
  selectedComponentId: string | null;
  isolatedComponentId: string | null;
  hiddenComponentIds: string[];
  explodeFactor: number;
  sectionEnabled: boolean;
  sectionOffset: number;
  overlayMode: ViewportOverlayMode;
  measureMode: boolean;
  measuredDistanceMm: number | null;
  cameraPreset: CameraPreset;
  cameraPresetTrigger: number;

  // Step-by-Step Design History Playback state
  playbackActive: boolean;
  playbackStepIndex: number; // 0 = empty workspace, 1..N = up to step N
  playbackPlaying: boolean;
  playbackSpeed: number; // 0.25, 0.5, 1, 2, 4, 8, 16

  // Systematic Diagram Step Scrubber state (0 = all steps shown, 1..N = active step)
  diagramStepIndex: number;

  // Live WebSocket job state
  liveJob: LiveJobState | null;

  setAuth: (token: string | null, user: UserProfile | null) => void;
  setAdminClaimed: (claimed: boolean) => void;
  setAuthModalOpen: (open: boolean) => void;
  setNewProjectModalOpen: (open: boolean) => void;
  setSelectedProjectId: (id: string | null) => void;
  setActiveTab: (tab: WorkspaceTab) => void;
  setDisciplinePreset: (preset: DisciplinePreset) => void;
  setUnitSystem: (u: UnitSystem) => void;
  setSelectedComponentId: (id: string | null) => void;
  setIsolatedComponentId: (id: string | null) => void;
  toggleComponentVisibility: (id: string) => void;
  resetVisibility: () => void;
  setExplodeFactor: (val: number) => void;
  setSectionEnabled: (enabled: boolean) => void;
  setSectionOffset: (offset: number) => void;
  setOverlayMode: (mode: ViewportOverlayMode) => void;
  setMeasureMode: (enabled: boolean) => void;
  setMeasuredDistanceMm: (dist: number | null) => void;
  triggerCameraPreset: (preset: CameraPreset) => void;
  setPlaybackActive: (active: boolean) => void;
  setPlaybackStepIndex: (idx: number) => void;
  setPlaybackPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setDiagramStepIndex: (idx: number) => void;
  setLiveJob: (job: LiveJobState | null) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  authToken: null,
  currentUser: null,
  adminClaimed: true,
  authModalOpen: false,
  newProjectModalOpen: false,

  selectedProjectId: null,
  activeTab: 'cad',
  disciplinePreset: 'all',
  unitSystem: 'SI',

  selectedComponentId: null,
  isolatedComponentId: null,
  hiddenComponentIds: [],
  explodeFactor: 0,
  sectionEnabled: false,
  sectionOffset: 0,
  overlayMode: 'pbr',
  measureMode: false,
  measuredDistanceMm: null,
  cameraPreset: 'iso',
  cameraPresetTrigger: 0,

  playbackActive: false,
  playbackStepIndex: 0,
  playbackPlaying: false,
  playbackSpeed: 1,
  diagramStepIndex: 0,

  liveJob: null,

  setAuth: (token, user) => set({ authToken: token, currentUser: user }),
  setAdminClaimed: (claimed) => set({ adminClaimed: claimed }),
  setAuthModalOpen: (open) => set({ authModalOpen: open }),
  setNewProjectModalOpen: (open) => set({ newProjectModalOpen: open }),
  setSelectedProjectId: (id) =>
    set({
      selectedProjectId: id,
      selectedComponentId: null,
      isolatedComponentId: null,
      hiddenComponentIds: [],
      measuredDistanceMm: null,
      playbackActive: false,
      playbackPlaying: false,
      playbackStepIndex: 0,
      diagramStepIndex: 0,
    }),
  setActiveTab: (tab) => set({ activeTab: tab }),
  setDisciplinePreset: (preset) => set({ disciplinePreset: preset }),
  setUnitSystem: (u) => set({ unitSystem: u }),
  setSelectedComponentId: (id) => set({ selectedComponentId: id }),
  setIsolatedComponentId: (id) => set({ isolatedComponentId: id }),
  toggleComponentVisibility: (id) =>
    set((state) => ({
      hiddenComponentIds: state.hiddenComponentIds.includes(id)
        ? state.hiddenComponentIds.filter((x) => x !== id)
        : [...state.hiddenComponentIds, id],
    })),
  resetVisibility: () => set({ isolatedComponentId: null, hiddenComponentIds: [] }),
  setExplodeFactor: (val) => set({ explodeFactor: val }),
  setSectionEnabled: (enabled) => set({ sectionEnabled: enabled }),
  setSectionOffset: (offset) => set({ sectionOffset: offset }),
  setOverlayMode: (mode) => set({ overlayMode: mode }),
  setMeasureMode: (enabled) => set({ measureMode: enabled, measuredDistanceMm: null }),
  setMeasuredDistanceMm: (dist) => set({ measuredDistanceMm: dist }),
  triggerCameraPreset: (preset) =>
    set((state) => ({ cameraPreset: preset, cameraPresetTrigger: state.cameraPresetTrigger + 1 })),
  setPlaybackActive: (active) => set({ playbackActive: active, playbackPlaying: active ? true : false }),
  setPlaybackStepIndex: (idx) => set({ playbackStepIndex: Math.max(0, idx) }),
  setPlaybackPlaying: (playing) => set({ playbackPlaying: playing }),
  setPlaybackSpeed: (speed) => set({ playbackSpeed: speed }),
  setDiagramStepIndex: (idx) => set({ diagramStepIndex: Math.max(0, idx) }),
  setLiveJob: (job) => set({ liveJob: job }),
}));
