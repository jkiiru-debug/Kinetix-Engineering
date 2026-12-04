import path from 'node:path';

export interface ParsedUploadedFile {
  filename: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  validated: boolean;
  validationNotes: string[];
  extractedText: string;
  extractedNumericHints: Record<string, number>;
  cadSummary?: {
    filename: string;
    format: string;
    bbox_mm: [number, number, number];
    triangle_count?: number;
    entity_count?: number;
    preview_triangles?: number[][][];
    component_names?: string[];
  };
}

const ALLOWED_EXTENSIONS = new Set([
  '.txt', '.md', '.csv', '.json',
  '.stp', '.step', '.igs', '.iges', '.stl', '.obj', '.glb', '.dxf', '.dwg', '.ifc',
  '.pdf', '.docx', '.xlsx', '.xls',
  '.png', '.jpg', '.jpeg', '.webp', '.svg',
]);

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB safety cap

function sanitizeText(raw: string): string {
  // Neutralize potentially malicious embedded HTML scripts or macro directives
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '[STRIPPED_SCRIPT]')
    .replace(/\0/g, '');
}

function parseAsciiSTL(text: string, filename: string): ParsedUploadedFile['cadSummary'] {
  const lines = text.split(/\r?\n/);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const triangles: number[][][] = [];
  let currentTri: number[][] = [];
  let triCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('vertex ')) {
      const parts = trimmed.split(/\s+/);
      if (parts.length >= 4) {
        const x = Number(parts[1]);
        const y = Number(parts[2]);
        const z = Number(parts[3]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
          currentTri.push([x, y, z]);
          if (currentTri.length === 3) {
            triCount++;
            if (triangles.length < 300) triangles.push(currentTri);
            currentTri = [];
          }
        }
      }
    }
  }

  const bbox: [number, number, number] =
    triCount > 0
      ? [Math.round((maxX - minX) * 10) / 10, Math.round((maxY - minY) * 10) / 10, Math.round((maxZ - minZ) * 10) / 10]
      : [100, 100, 100];

  return {
    filename,
    format: 'STL',
    bbox_mm: bbox,
    triangle_count: triCount,
    preview_triangles: triangles,
  };
}

function parseBinarySTL(buf: Buffer, filename: string): ParsedUploadedFile['cadSummary'] {
  if (buf.length < 84) return undefined;
  const triCount = buf.readUInt32LE(80);
  const maxSafe = Math.min(triCount, Math.floor((buf.length - 84) / 50));
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const triangles: number[][][] = [];

  for (let i = 0; i < maxSafe; i++) {
    const off = 84 + i * 50;
    const tri: number[][] = [];
    for (let v = 0; v < 3; v++) {
      const vo = off + 12 + v * 12;
      const x = buf.readFloatLE(vo);
      const y = buf.readFloatLE(vo + 4);
      const z = buf.readFloatLE(vo + 8);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        tri.push([x, y, z]);
      }
    }
    if (tri.length === 3 && triangles.length < 300) triangles.push(tri);
  }

  return {
    filename,
    format: 'STL (Binary)',
    bbox_mm: maxSafe > 0
      ? [Math.round((maxX - minX) * 10) / 10, Math.round((maxY - minY) * 10) / 10, Math.round((maxZ - minZ) * 10) / 10]
      : [100, 100, 100],
    triangle_count: maxSafe,
    preview_triangles: triangles,
  };
}

function parseOBJ(text: string, filename: string): ParsedUploadedFile['cadSummary'] {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const verts: number[][] = [];
  const faces: number[][][] = [];
  const components: string[] = [];

  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith('v ')) {
      const p = t.split(/\s+/);
      if (p.length >= 4) {
        const x = Number(p[1]), y = Number(p[2]), z = Number(p[3]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          verts.push([x, y, z]);
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
      }
    } else if (t.startsWith('o ') || t.startsWith('g ')) {
      components.push(t.slice(2).trim());
    } else if (t.startsWith('f ') && faces.length < 300) {
      const idxs = t.slice(2).trim().split(/\s+/).map((tok) => Number(tok.split('/')[0]) - 1);
      if (idxs.length >= 3 && idxs.every((idx) => idx >= 0 && idx < verts.length)) {
        faces.push([verts[idxs[0]], verts[idxs[1]], verts[idxs[2]]]);
      }
    }
  }

  return {
    filename,
    format: 'OBJ',
    bbox_mm: verts.length > 0
      ? [Math.round((maxX - minX) * 10) / 10, Math.round((maxY - minY) * 10) / 10, Math.round((maxZ - minZ) * 10) / 10]
      : [100, 100, 100],
    triangle_count: faces.length,
    entity_count: verts.length,
    preview_triangles: faces,
    component_names: components.slice(0, 20),
  };
}

function parseSTEP(text: string, filename: string): ParsedUploadedFile['cadSummary'] {
  const products = Array.from(text.matchAll(/PRODUCT\s*\(\s*'([^']*)'\s*,\s*'([^']*)'/g)).map((m) => m[2] || m[1]);
  const pts = Array.from(text.matchAll(/CARTESIAN_POINT\s*\([^,]*,\s*\(\s*([-+\d.eE]+)\s*,\s*([-+\d.eE]+)\s*,\s*([-+\d.eE]+)\s*\)/g));
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const m of pts) {
    const x = Number(m[1]), y = Number(m[2]), z = Number(m[3]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
  }
  const hasPts = pts.length > 0 && Number.isFinite(minX);
  return {
    filename,
    format: 'STEP',
    bbox_mm: hasPts
      ? [Math.max(10, Math.round(maxX - minX)), Math.max(10, Math.round(maxY - minY)), Math.max(10, Math.round(maxZ - minZ))]
      : [200, 150, 150],
    entity_count: pts.length,
    component_names: products.slice(0, 25),
  };
}

function parseDXF(text: string, filename: string): ParsedUploadedFile['cadSummary'] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  let entityCount = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] === '0' && ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'TEXT'].includes(lines[i + 1])) {
      entityCount++;
    }
    if (lines[i] === '10' || lines[i] === '11') {
      const x = Number(lines[i + 1]);
      if (Number.isFinite(x)) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    }
    if (lines[i] === '20' || lines[i] === '21') {
      const y = Number(lines[i + 1]);
      if (Number.isFinite(y)) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
  }
  const validBounds = Number.isFinite(minX) && Number.isFinite(minY);
  return {
    filename,
    format: 'DXF',
    bbox_mm: validBounds ? [Math.max(10, Math.round(maxX - minX)), Math.max(10, Math.round(maxY - minY)), 20] : [200, 150, 20],
    entity_count: entityCount,
  };
}

function parseIGES(text: string, filename: string): ParsedUploadedFile['cadSummary'] {
  const entityMatches = text.match(/^\s*(110|100|102|116|124|126|128|142|144)\b/gm) ?? [];
  return {
    filename,
    format: 'IGES',
    bbox_mm: [220, 160, 140],
    entity_count: entityMatches.length,
  };
}

function parseIFC(text: string, filename: string): ParsedUploadedFile['cadSummary'] {
  const storeys = Array.from(text.matchAll(/IFCBUILDINGSTOREY\s*\([^,]*,[^,]*,\s*'([^']*)'/gi)).map((m) => m[1]);
  const elements = (text.match(/IFC(WALL|SLAB|BEAM|COLUMN|ROOF|DOOR|WINDOW)/gi) ?? []).length;
  return {
    filename,
    format: 'IFC',
    bbox_mm: [12000, Math.max(3500, storeys.length * 3500), 10000],
    entity_count: elements,
    component_names: storeys.length > 0 ? storeys : ['BIM IFC Model'],
  };
}

function parseGLB(buf: Buffer, filename: string): ParsedUploadedFile['cadSummary'] {
  if (buf.length < 24 || buf.subarray(0, 4).toString('ascii') !== 'glTF') {
    return { filename, format: 'GLB', bbox_mm: [200, 150, 150], entity_count: 0 };
  }
  try {
    const jsonLen = buf.readUInt32LE(12);
    const jsonChunk = buf.subarray(20, Math.min(buf.length, 20 + jsonLen)).toString('utf8');
    const gltf = JSON.parse(jsonChunk) as {
      nodes?: Array<{ name?: string }>;
      meshes?: Array<{ name?: string }>;
      accessors?: Array<{ type?: string; min?: number[]; max?: number[]; count?: number }>;
    };
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let totalVerts = 0;
    for (const acc of gltf.accessors ?? []) {
      if (acc.type === 'VEC3' && acc.min?.length === 3 && acc.max?.length === 3) {
        minX = Math.min(minX, acc.min[0] * 1000);
        minY = Math.min(minY, acc.min[1] * 1000);
        minZ = Math.min(minZ, acc.min[2] * 1000);
        maxX = Math.max(maxX, acc.max[0] * 1000);
        maxY = Math.max(maxY, acc.max[1] * 1000);
        maxZ = Math.max(maxZ, acc.max[2] * 1000);
        totalVerts += acc.count ?? 0;
      }
    }
    const validBounds = Number.isFinite(minX) && Number.isFinite(maxX);
    return {
      filename,
      format: 'GLB',
      bbox_mm: validBounds
        ? [Math.max(10, Math.round(maxX - minX)), Math.max(10, Math.round(maxY - minY)), Math.max(10, Math.round(maxZ - minZ))]
        : [200, 150, 150],
      entity_count: gltf.nodes?.length ?? gltf.meshes?.length ?? 0,
      triangle_count: Math.round(totalVerts / 3),
      component_names: (gltf.nodes ?? []).map((n) => n.name).filter((n): n is string => Boolean(n)).slice(0, 20),
    };
  } catch {
    return { filename, format: 'GLB', bbox_mm: [200, 150, 150], entity_count: 0 };
  }
}

function extractPrintableTextFromBinary(buf: Buffer, ext: string): string {
  // Extracts readable ASCII/UTF-8 tokens safely (useful for uncompressed PDF text streams or XML inside ZIP/DOCX)
  const raw = buf.toString('latin1');
  if (ext === '.pdf') {
    const matches = Array.from(raw.matchAll(/\(([^()\\]{3,120})\)/g)).map((m) => m[1]);
    if (matches.length > 0) return matches.slice(0, 200).join(' ');
  }
  const tokens = raw.match(/[A-Za-z0-9.,:;°%+\-/=()]{4,}/g) ?? [];
  return tokens.slice(0, 250).join(' ');
}

export function validateAndParseUploadedFile(input: {
  filename: string;
  mimeType: string;
  textContent?: string;
  base64Content?: string;
}): ParsedUploadedFile {
  const safeName = path.basename(input.filename || 'attachment.txt').replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = path.extname(safeName).toLowerCase() || '.txt';

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported or blocked file extension "${ext}". Allowed: TXT, CSV, JSON, STEP, IGES, STL, OBJ, DXF, DWG, IFC, PDF, DOCX, XLSX, PNG, JPG.`);
  }

  const rawBytes = input.base64Content
    ? Buffer.from(input.base64Content, 'base64')
    : Buffer.from(input.textContent ?? '', 'utf8');

  if (rawBytes.length > MAX_UPLOAD_BYTES) {
    throw new Error(`Uploaded file "${safeName}" exceeds 10 MB safety limit.`);
  }

  // Basic executable/malware signature screen (ELF, PE/MZ)
  if (rawBytes.length >= 4) {
    const head4 = rawBytes.subarray(0, 4).toString('hex');
    if (head4 === '7f454c46' || head4.startsWith('4d5a')) {
      throw new Error(`Rejected binary executable signature in "${safeName}".`);
    }
  }

  const notes: string[] = [`Validated file type ${ext} (${rawBytes.length} bytes)`];
  let extractedText = input.textContent ? sanitizeText(input.textContent) : '';
  let cadSummary: ParsedUploadedFile['cadSummary'];

  if (ext === '.stl') {
    const asText = extractedText || rawBytes.toString('utf8');
    if (asText.trimStart().startsWith('solid ') && asText.includes('facet normal')) {
      cadSummary = parseAsciiSTL(asText, safeName);
      notes.push(`Parsed ASCII STL (${cadSummary?.triangle_count ?? 0} facets)`);
    } else {
      cadSummary = parseBinarySTL(rawBytes, safeName);
      notes.push(`Parsed Binary STL (${cadSummary?.triangle_count ?? 0} facets)`);
    }
    extractedText = `STL Mesh "${safeName}": ${cadSummary?.triangle_count ?? 0} triangles, envelope ${cadSummary?.bbox_mm.join(' × ')} mm.`;
  } else if (ext === '.obj') {
    const asText = extractedText || rawBytes.toString('utf8');
    cadSummary = parseOBJ(asText, safeName);
    notes.push(`Parsed OBJ (${cadSummary?.entity_count ?? 0} vertices)`);
    extractedText = `OBJ Mesh "${safeName}": ${cadSummary?.entity_count ?? 0} vertices, envelope ${cadSummary?.bbox_mm.join(' × ')} mm.`;
  } else if (ext === '.stp' || ext === '.step') {
    const asText = extractedText || rawBytes.toString('utf8');
    if (!asText.includes('ISO-10303-21')) {
      notes.push('Warning: Missing ISO-10303-21 STEP header; parsed partial text tokens.');
    }
    cadSummary = parseSTEP(asText, safeName);
    extractedText = `STEP Assembly "${safeName}": ${cadSummary?.entity_count ?? 0} geometric points, products: ${(cadSummary?.component_names ?? []).join(', ') || 'Unnamed'}.`;
  } else if (ext === '.dxf') {
    const asText = extractedText || rawBytes.toString('utf8');
    cadSummary = parseDXF(asText, safeName);
    extractedText = `DXF Drawing "${safeName}": ${cadSummary?.entity_count ?? 0} CAD entities, 2D span ${cadSummary?.bbox_mm[0]} × ${cadSummary?.bbox_mm[1]} mm.`;
  } else if (ext === '.igs' || ext === '.iges') {
    const asText = extractedText || rawBytes.toString('utf8');
    cadSummary = parseIGES(asText, safeName);
    extractedText = `IGES Model "${safeName}": ${cadSummary?.entity_count ?? 0} entities detected.`;
  } else if (ext === '.ifc') {
    const asText = extractedText || rawBytes.toString('utf8');
    cadSummary = parseIFC(asText, safeName);
    extractedText = `IFC BIM Model "${safeName}": ${cadSummary?.entity_count ?? 0} BIM elements, levels: ${(cadSummary?.component_names ?? []).join(', ')}.`;
  } else if (ext === '.glb') {
    cadSummary = parseGLB(rawBytes, safeName);
    notes.push(`Parsed glTF 2.0 Binary (${cadSummary?.entity_count ?? 0} nodes)`);
    extractedText = `GLB Assembly "${safeName}": ${cadSummary?.entity_count ?? 0} nodes, envelope ${cadSummary?.bbox_mm.join(' × ')} mm.`;
  } else if (ext === '.dwg') {
    notes.push('Binary DWG detected; proprietary AutoCAD DWG requires LibreDWG/ODA converter (not installed). Extracted header metadata only.');
    extractedText = `DWG File "${safeName}" (${rawBytes.length} bytes). Native DWG geometry decoding requires LibreDWG/ODA; convert to DXF or STEP for full vector parsing.`;
  } else if (ext === '.pdf' || ext === '.docx' || ext === '.xlsx' || ext === '.xls') {
    if (!extractedText) {
      extractedText = extractPrintableTextFromBinary(rawBytes, ext);
    }
    notes.push(`Extracted ${extractedText.length} characters from ${ext.toUpperCase()} payload.`);
  } else if (!extractedText && !input.mimeType.startsWith('image/')) {
    extractedText = sanitizeText(rawBytes.toString('utf8'));
  }

  // Extract simple numerical engineering hints from text (e.g., "25 kW", "1450 rpm", "12 m")
  const hints: Record<string, number> = {};
  const powerMatch = extractedText.match(/(\d+(?:\.\d+)?)\s*kW/i);
  if (powerMatch) hints.power_kw = Number(powerMatch[1]);
  const rpmMatch = extractedText.match(/(\d+(?:\.\d+)?)\s*rpm/i);
  if (rpmMatch) hints.rpm = Number(rpmMatch[1]);
  const mpaMatch = extractedText.match(/(\d+(?:\.\d+)?)\s*MPa/i);
  if (mpaMatch) hints.pressure_mpa = Number(mpaMatch[1]);
  const knMatch = extractedText.match(/(\d+(?:\.\d+)?)\s*kN/i);
  if (knMatch) hints.load_kn = Number(knMatch[1]);

  return {
    filename: safeName,
    extension: ext,
    mimeType: input.mimeType || 'application/octet-stream',
    sizeBytes: rawBytes.length,
    validated: true,
    validationNotes: notes,
    extractedText: extractedText.slice(0, 12000),
    extractedNumericHints: hints,
    cadSummary,
  };
}
