import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';

function fileToGenerativePart(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1];
      if (!base64) return reject(new Error('Kon afbeelding niet lezen.'));
      resolve({
        inlineData: {
          data: base64,
          mimeType: file.type || 'image/jpeg'
        }
      });
    };
    reader.onerror = () => reject(new Error('Bestand lezen mislukt.'));
    reader.readAsDataURL(file);
  });
}

async function detectWithBrowserAPI(file) {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null;
  }

  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    if (!supported || supported.length === 0) return null;

    const detector = new window.BarcodeDetector({ formats: supported });
    const bitmap = await createImageBitmap(file);
    const results = await detector.detect(bitmap);
    bitmap.close?.();

    if (results && results.length > 0 && results[0].rawValue) {
      const first = results[0];
      const fmt = (first.format || '').toLowerCase();
      const is2D = fmt.includes('qr') || fmt.includes('data_matrix') || fmt.includes('aztec');
      return {
        code: first.rawValue.trim(),
        codeType: is2D ? 'qr' : 'barcode',
        storeName: ''
      };
    }
  } catch (err) {
    console.debug('Browser BarcodeDetector fallback naar AI:', err);
  }
  return null;
}

async function detectWithGemini(file) {
  const apiKey = window.HA_CONFIG?.GEMINI_API_KEY;
  if (!apiKey) return null;

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: 'gemini-3.5-flash-lite',
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          code: {
            type: SchemaType.STRING,
            description:
              'The exact decoded barcode digits (e.g. EAN-13, Code 128) or QR code text/URL from the image. Remove spaces inside numeric barcodes. Empty string if none found.'
          },
          code_type: {
            type: SchemaType.STRING,
            description:
              '"barcode" if the image shows a 1D linear barcode, or "qr" if it shows a 2D QR code / DataMatrix.'
          },
          store_name: {
            type: SchemaType.STRING,
            description:
              'Store or brand name visible on the loyalty card/screenshot (e.g. Colruyt Xtra, Delhaize, Kruidvat, Carrefour), or empty string if unclear.'
          }
        },
        required: ['code', 'code_type', 'store_name']
      }
    }
  });

  const imagePart = await fileToGenerativePart(file);
  const prompt =
    'Read and decode the barcode or QR code from this loyalty card photo or screenshot. Return the exact numeric/text code value, whether it is a 1D "barcode" or 2D "qr" code, and the store name if visible.';

  const result = await model.generateContent([prompt, imagePart]);
  const rawText = result.response.text().replace(/```json/gi, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(rawText);

  if (!parsed?.code || !parsed.code.trim()) {
    return null;
  }

  return {
    code: parsed.code.trim(),
    codeType: parsed.code_type === 'qr' ? 'qr' : 'barcode',
    storeName: (parsed.store_name || '').trim()
  };
}

export async function parseCodeFromImage(file) {
  // 1. Probeer eerst directe browser-herkenning (instant & offline)
  const nativeResult = await detectWithBrowserAPI(file);
  if (nativeResult?.code) {
    // Optioneel winkelnaam aanvullen via AI indien gewenst, maar retourneer direct de code
    return nativeResult;
  }

  // 2. Fallback naar Gemini Vision voor alle browsers (Safari/Firefox) en gedraaide/lastige foto's
  return await detectWithGemini(file);
}