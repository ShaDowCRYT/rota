export type NotificationTypes = {
  shift_changes: boolean;
  swaps: boolean;
  billing: boolean;
};

export type Theme = "light" | "dark" | "system";

export interface SettingsPatch {
  quietEnabled?: boolean;
  quietStartMin?: number;
  quietEndMin?: number;
  timeZone?: string;
  notifTypes?: Partial<NotificationTypes>;
  language?: string;
  theme?: Theme;
}

export interface SettingsView {
  quietEnabled: boolean;
  quietStartMin: number;
  quietEndMin: number;
  timeZone: string;
  notifTypes: NotificationTypes;
  language: string;
  theme: Theme;
  fieldUpdatedAt: Record<string, string>;
  updatedAt: string;
}

export interface SettingsRecord extends Omit<SettingsView, "fieldUpdatedAt" | "updatedAt"> {
  userId: string;
  fieldUpdatedAt: Record<string, unknown>;
  updatedAt: Date;
}

export interface SettingsRepository {
  find(userId: string): Promise<SettingsRecord | undefined>;
  ensure(userId: string, now: Date): Promise<SettingsRecord>;
  update(
    userId: string,
    patch: SettingsPatch,
    changedFields: readonly string[],
    now: Date,
  ): Promise<SettingsRecord>;
}

export interface SettingsService {
  get(userId: string): Promise<SettingsView>;
  patch(userId: string, input: SettingsPatch): Promise<SettingsView>;
}
