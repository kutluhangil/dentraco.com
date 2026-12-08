import { accessSync, constants, mkdirSync } from "node:fs";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { articles as seedArticles } from "@/data/articles";
import { doctors as seedDoctors } from "@/data/doctors";
import { hospitals as seedHospitals } from "@/data/hospitals";
import { sampleReviews } from "@/data/reviews";
import { seedUsers } from "@/data/users";
import type { ActivityItem, Appointment, Article, Doctor, Hospital, PublicUser, Review, User } from "@/lib/types";

export interface DbCollections {
  users: User[];
  doctors: Doctor[];
  hospitals: Hospital[];
  reviews: Review[];
  articles: Article[];
  appointments: Appointment[];
  activity: ActivityItem[];
}

export type CollectionName = keyof DbCollections;

const FALLBACK_DATA_DIR = path.join("/tmp", "dentraco-data");

function cloneSeed<T>(value: T): T {
  return structuredClone(value);
}

function defaultCollection<K extends CollectionName>(name: K): DbCollections[K] {
  switch (name) {
    case "users":
      return cloneSeed(seedUsers) as DbCollections[K];
    case "doctors":
      return cloneSeed(seedDoctors) as DbCollections[K];
    case "hospitals":
      return cloneSeed(seedHospitals) as DbCollections[K];
    case "reviews":
      return cloneSeed(sampleReviews) as DbCollections[K];
    case "articles":
      return cloneSeed(seedArticles) as DbCollections[K];
    case "appointments":
      return [] as unknown as DbCollections[K];
    case "activity":
      return [] as unknown as DbCollections[K];
  }
}

export function resolveDataDir(): string {
  const configured = process.env.DENTRACO_DATA_DIR?.trim();
  if (configured) {
    mkdirSync(configured, { recursive: true });
    return configured;
  }

  const primary = path.join(process.cwd(), ".data");
  try {
    mkdirSync(primary, { recursive: true });
    accessSync(primary, constants.W_OK);
    return primary;
  } catch {
    mkdirSync(FALLBACK_DATA_DIR, { recursive: true });
    return FALLBACK_DATA_DIR;
  }
}

const dirLocks = new Map<string, Promise<void>>();

async function withDirLock<T>(dir: string, task: () => Promise<T>): Promise<T> {
  const previous = dirLocks.get(dir) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  dirLocks.set(dir, current);

  await previous;
  try {
    return await task();
  } finally {
    release();
    if (dirLocks.get(dir) === current) {
      dirLocks.delete(dir);
    }
  }
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const base = path.basename(filePath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`);
  try {
    await writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
    await rename(tmpPath, filePath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function readOrSeedCollection<K extends CollectionName>(dir: string, name: K): Promise<DbCollections[K]> {
  const filePath = path.join(dir, `${name}.json`);
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as DbCollections[K];
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") {
      throw err;
    }
    const seeded = defaultCollection(name);
    await atomicWriteJson(filePath, seeded);
    return seeded;
  }
}

export async function readCollection<K extends CollectionName>(name: K): Promise<DbCollections[K]> {
  const dir = resolveDataDir();
  return withDirLock(dir, () => readOrSeedCollection(dir, name));
}

export async function writeCollection<K extends CollectionName>(name: K, items: DbCollections[K]): Promise<DbCollections[K]> {
  const dir = resolveDataDir();
  return withDirLock(dir, async () => {
    await atomicWriteJson(path.join(dir, `${name}.json`), items);
    return items;
  });
}

export async function mutateCollection<K extends CollectionName, R>(
  name: K,
  updater: (current: DbCollections[K]) => Promise<{ next: DbCollections[K]; result: R }> | { next: DbCollections[K]; result: R },
): Promise<R> {
  const dir = resolveDataDir();
  return withDirLock(dir, async () => {
    const current = await readOrSeedCollection(dir, name);
    const { next, result } = await updater(current);
    await atomicWriteJson(path.join(dir, `${name}.json`), next);
    return result;
  });
}

export async function readAllCollections(): Promise<DbCollections> {
  const dir = resolveDataDir();
  return withDirLock(dir, async () => {
    const [users, doctors, hospitals, reviews, articles, appointments, activity] = await Promise.all([
      readOrSeedCollection(dir, "users"),
      readOrSeedCollection(dir, "doctors"),
      readOrSeedCollection(dir, "hospitals"),
      readOrSeedCollection(dir, "reviews"),
      readOrSeedCollection(dir, "articles"),
      readOrSeedCollection(dir, "appointments"),
      readOrSeedCollection(dir, "activity"),
    ]);
    return { users, doctors, hospitals, reviews, articles, appointments, activity };
  });
}

export async function resetCollections(): Promise<DbCollections> {
  const dir = resolveDataDir();
  return withDirLock(dir, async () => {
    const fresh: DbCollections = {
      users: defaultCollection("users"),
      doctors: defaultCollection("doctors"),
      hospitals: defaultCollection("hospitals"),
      reviews: defaultCollection("reviews"),
      articles: defaultCollection("articles"),
      appointments: defaultCollection("appointments"),
      activity: defaultCollection("activity"),
    };
    await Promise.all(
      (Object.keys(fresh) as CollectionName[]).map((name) => atomicWriteJson(path.join(dir, `${name}.json`), fresh[name])),
    );
    return fresh;
  });
}

export async function appendActivity(actor: string, text: string): Promise<ActivityItem> {
  const item: ActivityItem = {
    id: `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    actor,
    text,
  };
  await mutateCollection("activity", (list) => ({
    next: [item, ...list].slice(0, 40),
    result: item,
  }));
  return item;
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _ignored, ...rest } = user;
  void _ignored;
  return rest;
}
