import {
  AiInsightStructured,
  AiInsightSurface,
  AiLanguage,
  GroundedHeatContext,
} from './aiTypes.js';

const EMERGENCY_REGEX = /\b(heat\s*stroke|unconscious|faint|seizure|confusion|delirium|vomit|collapse|emergency|108|112|chest\s*pain|dizzy|dizziness)\b/i;

export function detectEmergencySymptom(text: string): boolean {
  return EMERGENCY_REGEX.test(text);
}

function fmtNum(v: number | null | undefined, unit: string): string {
  return typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(1)}${unit}` : 'Not available';
}

export function buildEmergencyNote(lang: AiLanguage): string {
  if (lang === 'hi') {
    return 'आपातकाल: हीटस्ट्रोक के लक्षण (चक्कर, भ्रम, उल्टी, बेहोशी) हों तो तुरंत 108 (एम्बुलेंस) या 112 पर कॉल करें और शरीर को ठंडा रखें।';
  }
  if (lang === 'mr') {
    return 'आणीबाणी: उष्माघाताची लक्षणे (चक्कर, गोंधळ, उलट्या, बेशुद्ध होणे) दिसल्यास त्वरित 108 (रुग्णवाहिका) किंवा 112 वर कॉल करा आणि शरीर थंड ठेवा.';
  }
  return 'Emergency: For heatstroke signs (confusion, dizziness, vomiting, collapse), call 108 (ambulance) or 112 immediately and move to shade/cooling.';
}

export function buildDeterministicChatFallback(
  userMessage: string,
  ctx: GroundedHeatContext,
  lang: AiLanguage
): string {
  const c = ctx.current;
  const h = ctx.historical;
  const w = ctx.officialWarnings;
  const loc = ctx.location.name;
  const urgent = detectEmergencySymptom(userMessage);

  const histLineEn = h.climatologyAvailable
    ? `20-yr NASA POWER normal (this month, MERRA-2): daily max ${fmtNum(h.currentMonthNormalMaxC, '°C')}` +
      (h.departureFromNormalC !== null ? ` (today's forecast max departure ${h.departureFromNormalC >= 0 ? '+' : ''}${h.departureFromNormalC.toFixed(1)}°C)` : '')
    : '20-yr climatology baseline: Not available.';

  const era5LineEn = h.era5RecentMeanTempC !== null
    ? `Recent ERA5 daily sample (${h.era5RecentDate ?? 'T-7d'}, Open-Meteo archive proxy): ${fmtNum(h.era5RecentMeanTempC, '°C')}.`
    : 'Recent ERA5 T-7d sample: Not available.';

  const alertLineEn =
    w.sachetStatus === 'LIVE' || w.sachetStatus === 'NOT_MODIFIED_CACHED'
      ? `NDMA SACHET official alerts matching location: ${w.sachetMatchedCount}.`
      : `NDMA SACHET official feed status: ${w.sachetStatus} (cannot confirm absence of warnings).`;

  const hospLineEn =
    ctx.nearbyHealthcare.length > 0
      ? `Nearest mapped hospital: ${ctx.nearbyHealthcare[0].name}${ctx.nearbyHealthcare[0].distanceKm !== null ? ` (${ctx.nearbyHealthcare[0].distanceKm.toFixed(1)} km)` : ''}.`
      : 'Nearest hospital lookup: Not available.';

  if (lang === 'hi') {
    const lines = [
      `📍 **${loc}** — सत्यापित डेटा सारांश (AI प्रदाता अनुपलब्ध; नियम-आधारित उत्तर):`,
      c.available
        ? `• तापमान: ${fmtNum(c.tempC, '°C')} | आर्द्रता: ${c.humidityPct !== null ? `${c.humidityPct}%` : 'उपलब्ध नहीं'} | WBGT: ${fmtNum(c.wbgtC, '°C')} | UTCI: ${fmtNum(c.utciC, '°C')} (${c.thermalCategory ?? 'अज्ञात'})`
        : '• वर्तमान मौसम डेटा: उपलब्ध नहीं।',
      `• पूर्वानुमान (अगले 5 दिन अधिकतम): ${fmtNum(ctx.forecast.maxTempNext5DaysC, '°C')} | ${ctx.forecast.heatwaveSummary}`,
      `• ऐतिहासिक संदर्भ: ${h.climatologyAvailable ? `NASA POWER 20-वर्षीय सामान्य अधिकतम ${fmtNum(h.currentMonthNormalMaxC, '°C')}` : 'उपलब्ध नहीं'} | ERA5 (T-7d): ${fmtNum(h.era5RecentMeanTempC, '°C')}`,
      `• आधिकारिक चेतावनियाँ: NDMA SACHET (${w.sachetStatus}) — ${w.sachetMatchedCount} मेल खाने वाली चेतावनियाँ।`,
      ctx.nearbyHealthcare.length > 0
        ? `• निकटतम अस्पताल: ${ctx.nearbyHealthcare[0].name}${ctx.nearbyHealthcare[0].distanceKm !== null ? ` (${ctx.nearbyHealthcare[0].distanceKm.toFixed(1)} किमी)` : ''}`
        : '• निकटतम अस्पताल: उपलब्ध नहीं।',
      urgent ? `\n${buildEmergencyNote('hi')}` : '• सुझाव: दिन के उच्च ताप समय में पानी पीते रहें और छाया में आराम लें।',
    ];
    return lines.join('\n');
  }

  if (lang === 'mr') {
    const lines = [
      `📍 **${loc}** — प्रमाणित डेटा सारांश (AI प्रदाता उपलब्ध नाहीत; नियम-आधारित उत्तर):`,
      c.available
        ? `• तापमान: ${fmtNum(c.tempC, '°C')} | आर्द्रता: ${c.humidityPct !== null ? `${c.humidityPct}%` : 'उपलब्ध नाही'} | WBGT: ${fmtNum(c.wbgtC, '°C')} | UTCI: ${fmtNum(c.utciC, '°C')} (${c.thermalCategory ?? 'अज्ञात'})`
        : '• सध्याचा हवामान डेटा: उपलब्ध नाही.',
      `• अंदाज (पुढील 5 दिवस कमाल): ${fmtNum(ctx.forecast.maxTempNext5DaysC, '°C')} | ${ctx.forecast.heatwaveSummary}`,
      `• ऐतिहासिक संदर्भ: ${h.climatologyAvailable ? `NASA POWER 20-वर्षीय सामान्य कमाल ${fmtNum(h.currentMonthNormalMaxC, '°C')}` : 'उपलब्ध नाही'} | ERA5 (T-7d): ${fmtNum(h.era5RecentMeanTempC, '°C')}`,
      `• अधिकृत इशारे: NDMA SACHET (${w.sachetStatus}) — ${w.sachetMatchedCount} संबंधित इशारे.`,
      ctx.nearbyHealthcare.length > 0
        ? `• जवळचे रुग्णालय: ${ctx.nearbyHealthcare[0].name}${ctx.nearbyHealthcare[0].distanceKm !== null ? ` (${ctx.nearbyHealthcare[0].distanceKm.toFixed(1)} किमी)` : ''}`
        : '• जवळचे रुग्णालय: उपलब्ध नाही.',
      urgent ? `\n${buildEmergencyNote('mr')}` : '• सल्ला: दुपारच्या उन्हात पुरेसे पाणी प्या आणि सावलीत विश्रांती घ्या.',
    ];
    return lines.join('\n');
  }

  const lines = [
    `**${loc}** — Grounded Rule-Based Summary (no external AI provider replied):`,
    c.available
      ? `• Current: ${fmtNum(c.tempC, '°C')} air | RH ${c.humidityPct !== null ? `${c.humidityPct}%` : 'Not available'} | WBGT ${fmtNum(c.wbgtC, '°C')} | UTCI ${fmtNum(c.utciC, '°C')} | Heat Index ${fmtNum(c.heatIndexC, '°C')} (${c.thermalCategory ?? 'Unknown'})`
      : '• Current weather telemetry: Not available.',
    `• Forecast (5-day peak): ${fmtNum(ctx.forecast.maxTempNext5DaysC, '°C')} — ${ctx.forecast.heatwaveSummary}`,
    `• Historical: ${histLineEn} ${era5LineEn}`,
    `• Warnings: ${alertLineEn} ${w.imdStatusNote}`,
    `• Role context (${ctx.roleSummary.role}): ${ctx.roleSummary.summaryLine}`,
    `• ${hospLineEn}`,
  ];
  if (urgent) {
    lines.push('', buildEmergencyNote('en'));
  } else {
    lines.push('• Tip: Hydrate regularly (NIOSH reference: ~1 cup every 15–20 min during hot outdoor work), take shaded breaks, and avoid strenuous peak-hour exposure.');
  }
  return lines.join('\n');
}

export function buildDeterministicInsightFallback(
  surface: AiInsightSurface,
  ctx: GroundedHeatContext,
  lang: AiLanguage
): AiInsightStructured {
  const c = ctx.current;
  const h = ctx.historical;
  const historicalComparison = h.climatologyAvailable
    ? `NASA POWER 20-yr normal daily max (this month, MERRA-2): ${fmtNum(h.currentMonthNormalMaxC, '°C')}` +
      (h.departureFromNormalC !== null ? ` · Today's forecast max departure: ${h.departureFromNormalC >= 0 ? '+' : ''}${h.departureFromNormalC.toFixed(1)}°C` : '') +
      (h.era5RecentMeanTempC !== null ? ` · ERA5 T-7d mean: ${fmtNum(h.era5RecentMeanTempC, '°C')}` : '')
    : 'Historical climatology comparison: Not available.';

  const headlinePrefix: Record<AiInsightSurface, string> = {
    citizen_home: 'Live Heat & Historic Context',
    citizen_risk: 'Personal Thermal Stress Drivers',
    worker_shift: 'NIOSH / ISO 7243 Shift Brief',
    healthcare_forecast: 'Clinical Heat Preparedness Brief',
    municipal_action: 'Municipal Priority Brief',
    disaster_sitrep: 'EOC Executive SitRep Brief',
  };

  if (lang === 'hi') {
    return {
      headline: `${ctx.location.name} — नियम-आधारित सारांश`,
      summary: c.available
        ? `वर्तमान तापमान ${fmtNum(c.tempC, '°C')}, WBGT ${fmtNum(c.wbgtC, '°C')}, UTCI ${fmtNum(c.utciC, '°C')} (${c.thermalCategory ?? 'अज्ञात'})। यह नियम-आधारित उत्तर है (AI सेवा अभी उपलब्ध नहीं है)।`
        : 'वर्तमान मौसम डेटा उपलब्ध नहीं है। कोई अनुमानित संख्या नहीं दिखाई गई है।',
      recommendations: [
        'लगातार पानी और इलेक्ट्रोलाइट लेते रहें, विशेषकर बाहरी काम या यात्रा के दौरान।',
        'दोपहर के उच्च ताप समय में भारी गतिविधि कम करें और छायादार विश्राम स्थान का उपयोग करें।',
        `NDMA SACHET स्थिति: ${ctx.officialWarnings.sachetStatus} (${ctx.officialWarnings.sachetMatchedCount} चेतावनियाँ)।`,
      ],
      historicalComparison,
      emergencyNote: buildEmergencyNote('hi'),
    };
  }

  if (lang === 'mr') {
    return {
      headline: `${ctx.location.name} — नियम-आधारित सारांश`,
      summary: c.available
        ? `सध्याचे तापमान ${fmtNum(c.tempC, '°C')}, WBGT ${fmtNum(c.wbgtC, '°C')}, UTCI ${fmtNum(c.utciC, '°C')} (${c.thermalCategory ?? 'अज्ञात'}). हे नियम-आधारित उत्तर आहे (AI सेवा सध्या उपलब्ध नाही).`
        : 'सध्याचा हवामान डेटा उपलब्ध नाही. कोणतेही अंदाजित आकडे दिलेले नाहीत.',
      recommendations: [
        'उन्हात बाहेर काम करताना किंवा प्रवासादरम्यान नियमित पाणी प्या.',
        'दुपारच्या उच्च तापमानाच्या वेळेत जड काम टाळा आणि सावलीत विश्रांती घ्या.',
        `NDMA SACHET स्थिती: ${ctx.officialWarnings.sachetStatus} (${ctx.officialWarnings.sachetMatchedCount} इशारे).`,
      ],
      historicalComparison,
      emergencyNote: buildEmergencyNote('mr'),
    };
  }

  const recs: string[] = [
    c.wbgtC !== null && c.wbgtC >= 30
      ? 'High WBGT screening range: shorten continuous outdoor intervals and rotate in shade/cooling.'
      : 'Maintain routine hydration and shade planning around the peak afternoon solar window.',
    ctx.forecast.heatwaveSummary,
    ctx.nearbyHealthcare.length > 0
      ? `Nearest mapped hospital: ${ctx.nearbyHealthcare[0].name}${ctx.nearbyHealthcare[0].distanceKm !== null ? ` (${ctx.nearbyHealthcare[0].distanceKm.toFixed(1)} km)` : ''}.`
      : 'Check Nearby Healthcare directory when coordinates are selected.',
  ];

  return {
    headline: `${headlinePrefix[surface]} — ${ctx.location.name}`,
    summary: c.available
      ? `Verified model telemetry shows ${fmtNum(c.tempC, '°C')} air temperature, ${fmtNum(c.wbgtC, '°C')} WBGT, and ${fmtNum(c.utciC, '°C')} UTCI (${c.thermalCategory ?? 'Unknown'} category). ${ctx.roleSummary.summaryLine}`
      : 'Live meteorological telemetry is currently unavailable; no synthetic values are fabricated.',
    recommendations: recs,
    historicalComparison,
    emergencyNote: buildEmergencyNote('en'),
  };
}
