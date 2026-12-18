export type LangText = { he: string; en: string };
export type Worker = {
  id: string;
  name: LangText;
  lat: number;
  lng: number;
  skills: string[];
  shiftStart: number;
  shiftEnd: number;
  stock: Record<string, number>;
  absent?: boolean;
};
export type Job = {
  id: string;
  title: LangText;
  lat: number;
  lng: number;
  duration: number;
  start: number;
  end: number;
  skill: string;
  part?: string;
  priority: number;
  area: LangText;
};
export type Assignment = { jobId: string; workerId: string; start: number; travel: number };
export type View = {
  he: boolean;
  workers: Worker[];
  jobs: Job[];
  before: Assignment[];
  after: Assignment[];
  selected: string | null;
  select: (jobId: string | null) => void;
};
export type Policy = { budget: number; allowMoves: boolean; allowOvertime: boolean };
export type Incident = {
  type: 'absence' | 'urgent' | 'inventory' | 'cancel' | 'traffic';
  workerId?: string;
  jobId?: string;
  minutes?: number;
};
export type Scenario = { id: string; title: LangText; message: LangText; events: Incident[] };
export type Plan = {
  id: string;
  assignments: Assignment[];
  unassigned: { jobId: string; reason: LangText }[];
  cost: number;
  changed: number;
  overtime: number;
  travel: number;
};
export type State = { workers: Worker[]; jobs: Job[]; assignments: Assignment[] };
