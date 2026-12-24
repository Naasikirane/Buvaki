import { useEffect, useState } from 'react';

const STORAGE_KEY = 'buvaki_country_code';
const ISO_COUNTRY_REGEX = /^[A-Z]{2}$/;
const INVALID_CODES = new Set(['XX', 'T1', 'ZZ']);

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Africa/Nairobi': 'KE',
  'Africa/Kampala': 'UG',
  'Africa/Dar_es_Salaam': 'TZ',
  'Africa/Kigali': 'RW',
  'Africa/Bujumbura': 'BI',
  'Africa/Addis_Ababa': 'ET',
  'Africa/Lagos': 'NG',
  'Africa/Accra': 'GH',
  'Africa/Johannesburg': 'ZA',
  'Africa/Cairo': 'EG',
  'Africa/Casablanca': 'MA',
  'Africa/Algiers': 'DZ',
  'Africa/Tunis': 'TN',
  'Africa/Kinshasa': 'CD',
  'Africa/Lubumbashi': 'CD',
  'Africa/Lusaka': 'ZM',
  'Africa/Harare': 'ZW',
  'Africa/Maputo': 'MZ',
  'Africa/Juba': 'SS',
  'Africa/Mogadishu': 'SO',
  'Europe/London': 'GB',
  'Europe/Dublin': 'IE',
  'Europe/Paris': 'FR',
  'Europe/Berlin': 'DE',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Zurich': 'CH',
  'Europe/Vienna': 'AT',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Helsinki': 'FI',
  'Europe/Warsaw': 'PL',
  'Europe/Lisbon': 'PT',
  'Europe/Athens': 'GR',
  'Europe/Istanbul': 'TR',
  'Europe/Moscow': 'RU',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'Pacific/Honolulu': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Montreal': 'CA',
  'America/Mexico_City': 'MX',
  'America/Sao_Paulo': 'BR',
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Bogota': 'CO',
  'America/Lima': 'PE',
  'America/Santiago': 'CL',
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Qatar': 'QA',
  'Asia/Jerusalem': 'IL',
  'Asia/Kolkata': 'IN',
  'Asia/Karachi': 'PK',
  'Asia/Dhaka': 'BD',
  'Asia/Bangkok': 'TH',
  'Asia/Singapore': 'SG',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Jakarta': 'ID',
  'Asia/Manila': 'PH',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Shanghai': 'CN',
  'Asia/Hong_Kong': 'HK',
  'Asia/Taipei': 'TW',
  'Asia/Seoul': 'KR',
  'Asia/Tokyo': 'JP',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Perth': 'AU',
  'Pacific/Auckland': 'NZ',
};

function sanitizeCountryCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (!ISO_COUNTRY_REGEX.test(upper) || INVALID_CODES.has(upper)) return null;
  return upper;
}

function getBrowserFallbackCountry(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && TIMEZONE_TO_COUNTRY[tz]) {
      return TIMEZONE_TO_COUNTRY[tz];
    }
  } catch {
    // Ignore
  }

  try {
    const candidates = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language,
      Intl.DateTimeFormat().resolvedOptions().locale,
    ];
    for (const loc of candidates) {
      if (!loc || typeof loc !== 'string') continue;
      const parts = loc.split(/[-_]/);
      if (parts.length >= 2) {
        const region = sanitizeCountryCode(parts[parts.length - 1]);
        if (region) return region;
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

let inFlightPromise: Promise<string | null> | null = null;

export function getCachedCountryCode(): string | null {
  try {
    return sanitizeCountryCode(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export async function fetchCountryCode(): Promise<string | null> {
  const cached = getCachedCountryCode();
  if (cached) return cached;
  if (inFlightPromise) return inFlightPromise;

  inFlightPromise = (async () => {
    try {
      const res = await fetch('/api/location/country', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { country?: string | null };
        const serverCode = sanitizeCountryCode(data?.country);
        if (serverCode) return serverCode;
      }
    } catch {
      // Fall back to browser locale/timezone
    }
    return getBrowserFallbackCountry();
  })();

  try {
    const code = await inFlightPromise;
    if (code) {
      try {
        sessionStorage.setItem(STORAGE_KEY, code);
      } catch {
        // Ignore storage errors
      }
    }
    return code;
  } finally {
    inFlightPromise = null;
  }
}

export function useCountryCode(): string | null {
  const [countryCode, setCountryCode] = useState<string | null>(() =>
    getCachedCountryCode()
  );

  useEffect(() => {
    let cancelled = false;
    if (countryCode) return;

    fetchCountryCode().then((code) => {
      if (cancelled || !code) return;
      setCountryCode(code);
      try {
        sessionStorage.setItem(STORAGE_KEY, code);
      } catch {
        // Ignore storage errors
      }
    });

    return () => {
      cancelled = true;
    };
  }, [countryCode]);

  return countryCode;
}
