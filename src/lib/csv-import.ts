import { Platform } from "react-native";

function pesanDevelopmentBuild(error: unknown): never {
  if (
    error instanceof Error &&
    error.message.includes("Cannot find native module")
  ) {
    throw new Error(
      "Fitur CSV memerlukan development build terbaru. Buat ulang dan pasang development build setelah menambahkan modul Expo.",
    );
  }
  throw error;
}

export function parseCsv(content: string): string[][] {
  content = content.replace(/^\uFEFF/, "");
  const firstLine = content.split(/\r?\n/, 1)[0] ?? "";
  const commaCount = [...firstLine].filter((character) => character === ",").length;
  const semicolonCount = [...firstLine].filter((character) => character === ";").length;
  const delimiter = semicolonCount > commaCount ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    const next = content[index + 1];

    if (character === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && next === "\n") index += 1;
      row.push(cell.trim());
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }

  row.push(cell.trim());
  if (row.some((value) => value.length > 0)) rows.push(row);
  return rows;
}

export async function pilihFileCsv(): Promise<string | null> {
  let DocumentPicker: typeof import("expo-document-picker");
  try {
    DocumentPicker = await import("expo-document-picker");
  } catch (error) {
    pesanDevelopmentBuild(error);
  }

  let result: Awaited<ReturnType<typeof DocumentPicker.getDocumentAsync>>;
  try {
    result = await DocumentPicker.getDocumentAsync({
      type: ["text/csv", "text/comma-separated-values", "application/vnd.ms-excel"],
      copyToCacheDirectory: true,
    });
  } catch (error) {
    pesanDevelopmentBuild(error);
  }
  if (result.canceled) return null;

  const asset = result.assets[0];
  if (Platform.OS === "web" && asset.file) return asset.file.text();
  try {
    const { File } = await import("expo-file-system");
    return new File(asset.uri).textSync();
  } catch (error) {
    pesanDevelopmentBuild(error);
  }
}

export async function bagikanTemplateCsv(
  fileName: string,
  content: string,
): Promise<void> {
  if (Platform.OS === "web") {
    throw new Error("Unduhan template CSV tersedia dari aplikasi Android atau iOS.");
  }
  let FileSystem: typeof import("expo-file-system");
  let Sharing: typeof import("expo-sharing");
  try {
    [FileSystem, Sharing] = await Promise.all([
      import("expo-file-system"),
      import("expo-sharing"),
    ]);
  } catch (error) {
    pesanDevelopmentBuild(error);
  }
  try {
    if (!(await Sharing.isAvailableAsync())) {
      throw new Error("Fitur berbagi file tidak tersedia pada perangkat ini.");
    }
  } catch (error) {
    pesanDevelopmentBuild(error);
  }

  try {
    const file = new FileSystem.File(
      FileSystem.Paths.cache,
      `${Date.now()}-${fileName}`,
    );
    file.create();
    await file.write(`\uFEFF${content}`);
    await Sharing.shareAsync(file.uri, {
      dialogTitle: "Simpan atau bagikan template CSV",
      mimeType: "text/csv",
      UTI: "public.comma-separated-values-text",
    });
  } catch (error) {
    pesanDevelopmentBuild(error);
  }
}

export function cariKolom(
  headers: string[],
  alternatives: string[],
  fallbackIndex: number,
): number {
  const normalized = headers.map((value) => value.trim().toLocaleLowerCase());
  const index = normalized.findIndex((header) => alternatives.includes(header));
  return index >= 0 ? index : fallbackIndex;
}

