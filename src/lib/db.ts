import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError } from './firebase';
import {
  OperationType,
  type AiMemoryCategory,
  type AiMemoryItem,
  type AiModelVersionRecord,
  type AiTrainingMethod,
  type AiVersionStatus,
  type AssetKind,
  type BenchmarkSuiteRunResult,
  type ChatMessage,
  type ChatMode,
  type GameProject,
  type HistoryEvent,
  type ProjectAsset,
  type ProjectGenre,
  type ProjectScript,
  type ProjectStatus,
  type ProjectUiScreen,
  type SavedAiBenchmarkRun,
  type ScriptCategory,
  type ScriptClassName,
  type UiType,
} from '../types';

function makeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
  return `${prefix}_${rand}`;
}

function clamp(str: string | undefined, max: number): string {
  return (str ?? '').trim().slice(0, max);
}

export async function syncUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: clamp(user.displayName || user.email?.split('@')[0] || 'Criador Roblox', 100),
        email: clamp(user.email || '', 200),
        photoURL: clamp(user.photoURL || '', 500),
        role: 'creator',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: clamp(user.displayName || user.email?.split('@')[0] || 'Criador Roblox', 100),
        email: clamp(user.email || '', 200),
        photoURL: clamp(user.photoURL || '', 500),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserProjects(uid: string): Promise<GameProject[]> {
  const path = 'projects';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GameProject);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createProject(
  uid: string,
  input: {
    name: string;
    genre: ProjectGenre;
    description: string;
    status?: ProjectStatus;
    thumbnailUrl?: string;
    planSummary?: string;
  },
): Promise<GameProject> {
  const id = makeId('proj');
  const path = `projects/${id}`;
  const payload = {
    id,
    ownerId: uid,
    name: clamp(input.name, 100) || 'Novo Jogo Roblox',
    genre: input.genre,
    description: clamp(input.description, 2000),
    status: input.status || 'draft',
    studioPlaceName: '',
    planSummary: clamp(input.planSummary, 12000),
    thumbnailUrl: clamp(input.thumbnailUrl, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', id), payload);
    await logHistoryEvent(uid, id, 'Projeto criado', `Projeto "${payload.name}" criado no workspace.`);
    return { ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProject(
  uid: string,
  projectId: string,
  patch: Partial<Pick<GameProject, 'name' | 'genre' | 'description' | 'status' | 'studioPlaceName' | 'planSummary' | 'thumbnailUrl'>>,
): Promise<void> {
  const path = `projects/${projectId}`;
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) updates.name = clamp(patch.name, 100);
  if (patch.genre !== undefined) updates.genre = patch.genre;
  if (patch.description !== undefined) updates.description = clamp(patch.description, 2000);
  if (patch.status !== undefined) updates.status = patch.status;
  if (patch.studioPlaceName !== undefined) updates.studioPlaceName = clamp(patch.studioPlaceName, 120);
  if (patch.planSummary !== undefined) updates.planSummary = clamp(patch.planSummary, 12000);
  if (patch.thumbnailUrl !== undefined) updates.thumbnailUrl = clamp(patch.thumbnailUrl, 500);
  try {
    await updateDoc(doc(db, 'projects', projectId), updates);
    await logHistoryEvent(uid, projectId, 'Projeto atualizado', `Dados do projeto atualizados.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProject(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function logHistoryEvent(
  uid: string,
  projectId: string,
  action: string,
  summary: string,
): Promise<void> {
  const id = makeId('evt');
  const path = `projects/${projectId}/history/${id}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'history', id), {
      id,
      projectId,
      ownerId: uid,
      action: clamp(action, 80),
      summary: clamp(summary, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchProjectScripts(uid: string, projectId: string): Promise<ProjectScript[]> {
  const path = `projects/${projectId}/scripts`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'scripts'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ProjectScript);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveProjectScript(
  uid: string,
  projectId: string,
  input: {
    name: string;
    className: ScriptClassName;
    location: string;
    category: ScriptCategory;
    description?: string;
    code: string;
  },
): Promise<ProjectScript> {
  const id = makeId('scr');
  const path = `projects/${projectId}/scripts/${id}`;
  const payload = {
    id,
    projectId,
    ownerId: uid,
    name: clamp(input.name, 100) || 'Script',
    className: input.className,
    location: clamp(input.location, 200) || 'ServerScriptService',
    category: input.category,
    description: clamp(input.description, 1000),
    code: clamp(input.code, 50000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', projectId, 'scripts', id), payload);
    await logHistoryEvent(uid, projectId, 'Script salvo', `${payload.name} (${payload.location})`);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteProjectScript(projectId: string, scriptId: string): Promise<void> {
  const path = `projects/${projectId}/scripts/${scriptId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'scripts', scriptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchProjectUiScreens(uid: string, projectId: string): Promise<ProjectUiScreen[]> {
  const path = `projects/${projectId}/uiScreens`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'uiScreens'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ProjectUiScreen);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveProjectUiScreen(
  uid: string,
  projectId: string,
  input: {
    name: string;
    uiType: UiType;
    luauCode: string;
    instanceSummary?: string;
  },
): Promise<ProjectUiScreen> {
  const id = makeId('ui');
  const path = `projects/${projectId}/uiScreens/${id}`;
  const payload = {
    id,
    projectId,
    ownerId: uid,
    name: clamp(input.name, 100) || 'Interface',
    uiType: input.uiType,
    luauCode: clamp(input.luauCode, 50000),
    instanceSummary: clamp(input.instanceSummary, 20000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', projectId, 'uiScreens', id), payload);
    await logHistoryEvent(uid, projectId, 'Interface salva', `${payload.name} (${payload.uiType})`);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchProjectMessages(uid: string, projectId: string): Promise<ChatMessage[]> {
  const path = `projects/${projectId}/chatMessages`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'chatMessages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ChatMessage);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveProjectMessage(
  uid: string,
  projectId: string,
  input: { role: 'user' | 'assistant'; mode: ChatMode; content: string },
): Promise<ChatMessage> {
  const id = makeId('msg');
  const path = `projects/${projectId}/chatMessages/${id}`;
  const payload = {
    id,
    projectId,
    ownerId: uid,
    role: input.role,
    mode: input.mode,
    content: clamp(input.content, 30000),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', projectId, 'chatMessages', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchProjectAssets(uid: string, projectId: string): Promise<ProjectAsset[]> {
  const path = `projects/${projectId}/assets`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'assets'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ProjectAsset);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveProjectAsset(
  uid: string,
  projectId: string,
  input: {
    kind: AssetKind;
    title: string;
    prompt?: string;
    content?: string;
    previewUrl?: string;
  },
): Promise<ProjectAsset> {
  const id = makeId('ast');
  const path = `projects/${projectId}/assets/${id}`;
  const payload = {
    id,
    projectId,
    ownerId: uid,
    kind: input.kind,
    title: clamp(input.title, 140) || 'Asset',
    prompt: clamp(input.prompt, 2000),
    content: clamp(input.content, 30000),
    previewUrl: clamp(input.previewUrl, 500),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', projectId, 'assets', id), payload);
    await logHistoryEvent(uid, projectId, 'Asset registrado', `${payload.title} (${payload.kind})`);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteProjectAsset(projectId: string, assetId: string): Promise<void> {
  const path = `projects/${projectId}/assets/${assetId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'assets', assetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchProjectHistory(uid: string, projectId: string): Promise<HistoryEvent[]> {
  const path = `projects/${projectId}/history`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'history'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as HistoryEvent);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------- Long-Term AI Memory CRUD ----------

export async function fetchAiMemories(uid: string): Promise<AiMemoryItem[]> {
  const path = `users/${uid}/aiMemories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'aiMemories'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(60),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AiMemoryItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAiMemory(
  uid: string,
  input: {
    title: string;
    category: AiMemoryCategory;
    content: string;
    source?: string;
    enabled?: boolean;
  },
): Promise<AiMemoryItem> {
  const id = makeId('mem');
  const path = `users/${uid}/aiMemories/${id}`;
  const payload = {
    id,
    ownerId: uid,
    title: clamp(input.title, 120) || 'Memória',
    category: input.category,
    content: clamp(input.content, 2000),
    source: clamp(input.source || 'manual', 80),
    enabled: input.enabled ?? true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'aiMemories', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAiMemory(
  uid: string,
  memoryId: string,
  patch: Partial<Pick<AiMemoryItem, 'title' | 'category' | 'content' | 'source' | 'enabled'>>,
): Promise<void> {
  const path = `users/${uid}/aiMemories/${memoryId}`;
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) updates.title = clamp(patch.title, 120);
  if (patch.category !== undefined) updates.category = patch.category;
  if (patch.content !== undefined) updates.content = clamp(patch.content, 2000);
  if (patch.source !== undefined) updates.source = clamp(patch.source, 80);
  if (patch.enabled !== undefined) updates.enabled = Boolean(patch.enabled);
  try {
    await updateDoc(doc(db, 'users', uid, 'aiMemories', memoryId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAiMemory(uid: string, memoryId: string): Promise<void> {
  const path = `users/${uid}/aiMemories/${memoryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'aiMemories', memoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Reproducible Benchmarks History ----------

export async function fetchAiBenchmarks(uid: string): Promise<SavedAiBenchmarkRun[]> {
  const path = `users/${uid}/aiBenchmarks`;
  try {
    const q = query(
      collection(db, 'users', uid, 'aiBenchmarks'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SavedAiBenchmarkRun);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAiBenchmarkRun(
  uid: string,
  run: BenchmarkSuiteRunResult,
): Promise<SavedAiBenchmarkRun> {
  const id = makeId('bmk');
  const path = `users/${uid}/aiBenchmarks/${id}`;
  const compactSummary = JSON.stringify({
    executedAt: run.executedAt,
    categoryScores: run.categoryScores,
    results: run.results.map((r) => ({
      taskId: r.taskId,
      title: r.title,
      categoryLabel: r.categoryLabel,
      score: r.score,
      passed: r.passed,
      latencyMs: r.latencyMs,
    })),
  }).slice(0, 19900);

  const payload = {
    id,
    ownerId: uid,
    versionTag: clamp(run.versionTag, 60) || 'rgcai-core-v1.0.0',
    engine: run.engine,
    totalTasks: Math.min(100, Math.max(0, Math.round(run.totalTasks))),
    passedTasks: Math.min(100, Math.max(0, Math.round(run.passedTasks))),
    overallScore: Math.min(100, Math.max(0, Math.round(run.overallScore))),
    totalDurationMs: Math.min(3600000, Math.max(0, Math.round(run.totalDurationMs))),
    summaryJson: compactSummary,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'aiBenchmarks', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAiBenchmarkRun(uid: string, runId: string): Promise<void> {
  const path = `users/${uid}/aiBenchmarks/${runId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'aiBenchmarks', runId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Model Evolution Version Registry ----------

export async function fetchAiVersions(uid: string): Promise<AiModelVersionRecord[]> {
  const path = `users/${uid}/aiVersions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'aiVersions'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AiModelVersionRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAiVersion(
  uid: string,
  input: {
    versionTag: string;
    baseModel: string;
    trainingMethod: AiTrainingMethod;
    status?: AiVersionStatus;
    benchmarkScore?: number;
    notes?: string;
  },
): Promise<AiModelVersionRecord> {
  const id = makeId('ver');
  const path = `users/${uid}/aiVersions/${id}`;
  const payload: Record<string, unknown> = {
    id,
    ownerId: uid,
    versionTag: clamp(input.versionTag, 60) || 'rgcai-candidate',
    baseModel: clamp(input.baseModel, 120) || 'open-weights-coder',
    trainingMethod: input.trainingMethod,
    status: input.status || 'draft',
    notes: clamp(input.notes, 2000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof input.benchmarkScore === 'number' && Number.isFinite(input.benchmarkScore)) {
    payload.benchmarkScore = Math.min(100, Math.max(0, Math.round(input.benchmarkScore)));
  }
  try {
    await setDoc(doc(db, 'users', uid, 'aiVersions', id), payload);
    return payload as unknown as AiModelVersionRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAiVersion(
  uid: string,
  versionId: string,
  patch: Partial<Pick<AiModelVersionRecord, 'baseModel' | 'trainingMethod' | 'status' | 'benchmarkScore' | 'notes'>>,
): Promise<void> {
  const path = `users/${uid}/aiVersions/${versionId}`;
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.baseModel !== undefined) updates.baseModel = clamp(patch.baseModel, 120);
  if (patch.trainingMethod !== undefined) updates.trainingMethod = patch.trainingMethod;
  if (patch.status !== undefined) updates.status = patch.status;
  if (patch.notes !== undefined) updates.notes = clamp(patch.notes, 2000);
  if (typeof patch.benchmarkScore === 'number' && Number.isFinite(patch.benchmarkScore)) {
    updates.benchmarkScore = Math.min(100, Math.max(0, Math.round(patch.benchmarkScore)));
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'aiVersions', versionId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAiVersion(uid: string, versionId: string): Promise<void> {
  const path = `users/${uid}/aiVersions/${versionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'aiVersions', versionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

