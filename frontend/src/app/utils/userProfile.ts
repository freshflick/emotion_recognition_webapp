export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  bio?: string;
  createdAt: number;
  theme: "light" | "dark" | "system";
}

const USER_STORAGE_KEY = "emotionmonitor_user";
const DEFAULT_USER: UserProfile = {
  id: "user-1",
  name: "User",
  email: "user@example.com",
  createdAt: Date.now(),
  theme: "system",
};

export function getUser(): UserProfile {
  const stored = localStorage.getItem(USER_STORAGE_KEY);
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch {
      return DEFAULT_USER;
    }
  }
  return DEFAULT_USER;
}

export function saveUser(user: UserProfile): void {
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

export function updateUser(updates: Partial<UserProfile>): UserProfile {
  const user = getUser();
  const updated = { ...user, ...updates };
  saveUser(updated);
  return updated;
}
