// Single place to change the persona name. PERSONA_NAME env overrides it.
export const PERSONA_NAME_PLACEHOLDER = 'لونا';
export const config = {
  personaName: process.env.PERSONA_NAME || PERSONA_NAME_PLACEHOLDER,
  ownerName: 'Obito Uchiha',
  ownerNumber: '249120591509',
  developerName: 'Obito Uchiha',
  developerNumber: '249120591509',
  botNumber: '249964318035',
  prefix: '.',
  timeZone: 'Africa/Khartoum',
  dataDir: process.env.DATA_DIR || process.env.AWAIS_DATA_DIR || '.data',
  geminiModels: ['gemini-3.5-flash-lite', 'gemini-3-flash-preview'],
};
