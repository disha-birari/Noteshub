export interface UniversityOption {
  name: string;
  country: string;
  city?: string;
  aliases?: string[];
  source: 'curated' | 'ror';
}

export const REAL_UNIVERSITIES: UniversityOption[] = [
  {
    name: 'Savitribai Phule Pune University',
    country: 'India',
    city: 'Pune, Maharashtra',
    aliases: ['SPPU', 'Pune University', 'Unipune'],
    source: 'curated',
  },
  {
    name: 'University of Mumbai',
    country: 'India',
    city: 'Mumbai, Maharashtra',
    aliases: ['MU', 'Mumbai University'],
    source: 'curated',
  },
  {
    name: 'Dr. Babasaheb Ambedkar Technological University',
    country: 'India',
    city: 'Lonere, Maharashtra',
    aliases: ['DBATU', 'BATU'],
    source: 'curated',
  },
  {
    name: 'Maharashtra State Board of Technical Education',
    country: 'India',
    city: 'Mumbai, Maharashtra',
    aliases: ['MSBTE'],
    source: 'curated',
  },
  {
    name: 'COEP Technological University',
    country: 'India',
    city: 'Pune, Maharashtra',
    aliases: ['COEP', 'College of Engineering Pune'],
    source: 'curated',
  },
  {
    name: 'Veermata Jijabai Technological Institute',
    country: 'India',
    city: 'Mumbai, Maharashtra',
    aliases: ['VJTI'],
    source: 'curated',
  },
  {
    name: 'Shivaji University',
    country: 'India',
    city: 'Kolhapur, Maharashtra',
    aliases: ['SUK'],
    source: 'curated',
  },
  {
    name: 'Rashtrasant Tukadoji Maharaj Nagpur University',
    country: 'India',
    city: 'Nagpur, Maharashtra',
    aliases: ['RTMNU', 'Nagpur University'],
    source: 'curated',
  },
  {
    name: 'Sant Gadge Baba Amravati University',
    country: 'India',
    city: 'Amravati, Maharashtra',
    aliases: ['SGBAU', 'Amravati University'],
    source: 'curated',
  },
  {
    name: 'Dr. Babasaheb Ambedkar Marathwada University',
    country: 'India',
    city: 'Aurangabad, Maharashtra',
    aliases: ['BAMU'],
    source: 'curated',
  },
  {
    name: 'Kavayitri Bahinabai Chaudhari North Maharashtra University',
    country: 'India',
    city: 'Jalgaon, Maharashtra',
    aliases: ['KBCNMU', 'NMU'],
    source: 'curated',
  },
  {
    name: 'MIT World Peace University',
    country: 'India',
    city: 'Pune, Maharashtra',
    aliases: ['MIT-WPU', 'MIT WPU'],
    source: 'curated',
  },
  {
    name: 'Symbiosis International University',
    country: 'India',
    city: 'Pune, Maharashtra',
    aliases: ['SIU', 'Symbiosis'],
    source: 'curated',
  },
  {
    name: 'Vishwakarma Institute of Technology',
    country: 'India',
    city: 'Pune, Maharashtra',
    aliases: ['VIT Pune'],
    source: 'curated',
  },
  {
    name: 'Anna University',
    country: 'India',
    city: 'Chennai, Tamil Nadu',
    aliases: ['AU Chennai'],
    source: 'curated',
  },
  {
    name: 'Visvesvaraya Technological University',
    country: 'India',
    city: 'Belagavi, Karnataka',
    aliases: ['VTU'],
    source: 'curated',
  },
  {
    name: 'Gujarat Technological University',
    country: 'India',
    city: 'Ahmedabad, Gujarat',
    aliases: ['GTU'],
    source: 'curated',
  },
  {
    name: 'Dr. A.P.J. Abdul Kalam Technical University',
    country: 'India',
    city: 'Lucknow, Uttar Pradesh',
    aliases: ['AKTU', 'UPTU'],
    source: 'curated',
  },
  {
    name: 'Jawaharlal Nehru Technological University Hyderabad',
    country: 'India',
    city: 'Hyderabad, Telangana',
    aliases: ['JNTUH', 'JNTU'],
    source: 'curated',
  },
  {
    name: 'Osmania University',
    country: 'India',
    city: 'Hyderabad, Telangana',
    aliases: ['OU'],
    source: 'curated',
  },
  {
    name: 'University of Delhi',
    country: 'India',
    city: 'New Delhi',
    aliases: ['DU', 'Delhi University'],
    source: 'curated',
  },
  {
    name: 'Banaras Hindu University',
    country: 'India',
    city: 'Varanasi, Uttar Pradesh',
    aliases: ['BHU'],
    source: 'curated',
  },
  {
    name: 'Indian Institute of Technology Bombay',
    country: 'India',
    city: 'Mumbai, Maharashtra',
    aliases: ['IIT Bombay', 'IITB'],
    source: 'curated',
  },
  {
    name: 'Indian Institute of Technology Delhi',
    country: 'India',
    city: 'New Delhi',
    aliases: ['IIT Delhi', 'IITD'],
    source: 'curated',
  },
  {
    name: 'Indian Institute of Technology Madras',
    country: 'India',
    city: 'Chennai, Tamil Nadu',
    aliases: ['IIT Madras', 'IITM'],
    source: 'curated',
  },
  {
    name: 'Indian Institute of Technology Kanpur',
    country: 'India',
    city: 'Kanpur, Uttar Pradesh',
    aliases: ['IIT Kanpur', 'IITK'],
    source: 'curated',
  },
  {
    name: 'Indian Institute of Technology Kharagpur',
    country: 'India',
    city: 'Kharagpur, West Bengal',
    aliases: ['IIT Kharagpur', 'IITKGP'],
    source: 'curated',
  },
  {
    name: 'National Institute of Technology Tiruchirappalli',
    country: 'India',
    city: 'Tiruchirappalli, Tamil Nadu',
    aliases: ['NIT Trichy', 'NITT'],
    source: 'curated',
  },
  {
    name: 'Birla Institute of Technology and Science, Pilani',
    country: 'India',
    city: 'Pilani, Rajasthan',
    aliases: ['BITS Pilani'],
    source: 'curated',
  },
  {
    name: 'Vellore Institute of Technology',
    country: 'India',
    city: 'Vellore, Tamil Nadu',
    aliases: ['VIT Vellore', 'VIT'],
    source: 'curated',
  },
  {
    name: 'SRM Institute of Science and Technology',
    country: 'India',
    city: 'Chennai, Tamil Nadu',
    aliases: ['SRM', 'SRMIST'],
    source: 'curated',
  },
  {
    name: 'Manipal Academy of Higher Education',
    country: 'India',
    city: 'Manipal, Karnataka',
    aliases: ['MAHE', 'Manipal University'],
    source: 'curated',
  },
  {
    name: 'Massachusetts Institute of Technology',
    country: 'United States',
    city: 'Cambridge, MA',
    aliases: ['MIT'],
    source: 'curated',
  },
  {
    name: 'Stanford University',
    country: 'United States',
    city: 'Stanford, CA',
    aliases: ['Stanford'],
    source: 'curated',
  },
  {
    name: 'Harvard University',
    country: 'United States',
    city: 'Cambridge, MA',
    aliases: ['Harvard'],
    source: 'curated',
  },
  {
    name: 'University of Oxford',
    country: 'United Kingdom',
    city: 'Oxford',
    aliases: ['Oxford'],
    source: 'curated',
  },
  {
    name: 'University of Cambridge',
    country: 'United Kingdom',
    city: 'Cambridge',
    aliases: ['Cambridge'],
    source: 'curated',
  },
];

interface RORNameEntry {
  value?: string;
  types?: string[];
}

interface RORLocationEntry {
  geonames_details?: {
    name?: string;
    country_name?: string;
  };
}

interface RORItem {
  names?: RORNameEntry[];
  locations?: RORLocationEntry[];
}

const rorSearchCache = new Map<string, UniversityOption[]>();

function matchCurated(queryText: string): UniversityOption[] {
  const q = queryText.trim().toLowerCase();
  if (!q) return REAL_UNIVERSITIES.slice(0, 12);

  return REAL_UNIVERSITIES.filter((u) => {
    if (u.name.toLowerCase().includes(q)) return true;
    if (u.city?.toLowerCase().includes(q)) return true;
    if (u.aliases?.some((a) => a.toLowerCase().includes(q))) return true;
    return false;
  });
}

async function fetchRORUniversities(
  queryText: string,
  signal?: AbortSignal
): Promise<UniversityOption[]> {
  const key = queryText.trim().toLowerCase();
  if (key.length < 2) return [];

  const cached = rorSearchCache.get(key);
  if (cached) return cached;

  const url = `https://api.ror.org/v2/organizations?query=${encodeURIComponent(
    queryText.trim()
  )}&filter=types:education`;

  const res = await fetch(url, { signal });
  if (!res.ok) return [];

  const data = (await res.json()) as { items?: RORItem[] };
  const items = Array.isArray(data.items) ? data.items : [];

  const mapped: UniversityOption[] = [];
  for (const item of items.slice(0, 15)) {
    const displayObj =
      item.names?.find((n) => n.types?.includes('ror_display')) || item.names?.[0];
    const name = displayObj?.value?.trim();
    if (!name) continue;

    const aliases = (item.names || [])
      .map((n) => n.value?.trim())
      .filter((v): v is string => Boolean(v && v !== name));

    const loc = item.locations?.[0]?.geonames_details;
    mapped.push({
      name,
      country: loc?.country_name || 'Global',
      city: loc?.name,
      aliases,
      source: 'ror',
    });
  }

  rorSearchCache.set(key, mapped);
  return mapped;
}

/**
 * Searches real existing universities worldwide (combining instant curated directory + live ROR v2 Registry).
 */
export async function searchRealUniversities(
  queryText: string,
  signal?: AbortSignal
): Promise<UniversityOption[]> {
  const localMatches = matchCurated(queryText);
  if (queryText.trim().length < 2) {
    return localMatches;
  }

  try {
    const rorMatches = await fetchRORUniversities(queryText, signal);
    const merged = new Map<string, UniversityOption>();

    for (const item of [...localMatches, ...rorMatches]) {
      const canonical = item.name.toLowerCase();
      if (!merged.has(canonical)) {
        merged.set(canonical, item);
      }
    }

    return Array.from(merged.values()).slice(0, 20);
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return localMatches;
  }
}

/**
 * Verifies whether a user-entered university name corresponds to a real existing institution
 * in our curated directory or live ROR v2 registry.
 */
export async function verifyRealUniversity(
  rawName: string
): Promise<{ valid: boolean; canonicalName?: string; message?: string }> {
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { valid: true };
  }

  const lower = cleaned.toLowerCase();

  // 1. Exact or alias match against curated real universities
  const curatedExact = REAL_UNIVERSITIES.find(
    (u) =>
      u.name.toLowerCase() === lower ||
      u.aliases?.some((a) => a.toLowerCase() === lower)
  );
  if (curatedExact) {
    return { valid: true, canonicalName: curatedExact.name };
  }

  // 2. Query live ROR v2 Official University Registry
  try {
    const results = await fetchRORUniversities(cleaned);
    const significantTokens = lower
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    const exactOrClose = results.find((opt) => {
      const candidateNames = [opt.name, ...(opt.aliases || [])].map((n) => n.toLowerCase());
      if (candidateNames.some((cn) => cn === lower || cn.includes(lower))) {
        return true;
      }
      if (significantTokens.length > 0) {
        return candidateNames.some((cn) => significantTokens.every((tok) => cn.includes(tok)));
      }
      return false;
    });

    if (exactOrClose) {
      return { valid: true, canonicalName: exactOrClose.name };
    }
  } catch {
    // Allow fallback check against partial curated match if offline
    const curatedPartial = REAL_UNIVERSITIES.find((u) =>
      u.name.toLowerCase().includes(lower)
    );
    if (curatedPartial) {
      return { valid: true, canonicalName: curatedPartial.name };
    }
  }

  return {
    valid: false,
    message: `"${cleaned}" could not be verified as an existing university. Please search and select a real university from the dropdown.`,
  };
}
