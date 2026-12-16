import {
  BarChart3,
  Bookmark,
  Clock,
  Copy,
  Download,
  FileText,
  HelpCircle,
  LayoutDashboard,
  Mic,
  Play,
  Presentation,
  RefreshCw,
  Settings,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide';

const ICON_MAP = {
  dashboard: LayoutDashboard,
  presentations: Presentation,
  recent: Clock,
  ai: Sparkles,
  rehearsal: Mic,
  analytics: BarChart3,
  voice: Mic,
  settings: Settings,
  help: HelpCircle,
  play: Play,
  upload: Upload,
  star: Star,
  bookmark: Bookmark,
  download: Download,
  refresh: RefreshCw,
  copy: Copy,
  trash: Trash2,
  file: FileText,
};

function attrsToString(attrs = {}) {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}="${String(v).replace(/"/g, '&quot;')}"`)
    .join(' ');
}

/**
 * Renders a tree-shaken Lucide SVG icon string safely without mutating the DOM twice.
 */
export function renderLucideIcon(name, { size = 18, strokeWidth = 1.9, className = '' } = {}) {
  const iconNode = ICON_MAP[name];
  if (!iconNode || !Array.isArray(iconNode)) return '';
  const children = iconNode
    .map(([tag, attrs]) => `<${tag} ${attrsToString(attrs)} />`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${className ? ` class="${className}"` : ''}>${children}</svg>`;
}
