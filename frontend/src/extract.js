// Extract transaction fields from a payment screenshot (UPI / bank / wallet).
// OCR runs in the browser (tesseract.js); the image never leaves the device.
const MERCHANTS = {
  grocery: ['grocery', 'supermarket', 'bigbasket', 'blinkit', 'zepto', 'dmart', 'kirana'],
  food: ['swiggy', 'zomato', 'restaurant', 'cafe', 'food', 'pizza', 'burger'],
  fuel: ['petrol', 'fuel', 'hpcl', 'iocl', 'bpcl', 'shell', 'diesel'],
  electronics: ['amazon', 'flipkart', 'croma', 'reliance digital', 'electronics', 'apple', 'samsung'],
  travel: ['irctc', 'makemytrip', 'goibibo', 'ola', 'uber', 'rapido', 'flight', 'hotel', 'railway'],
  crypto: ['crypto', 'binance', 'coinbase', 'wazirx', 'bitcoin', 'usdt'],
  luxury: ['luxury', 'tanishq', 'jewellery', 'jewelry', 'gold', 'watch'],
  pharmacy: ['pharmacy', 'apollo', 'medplus', 'medical', 'pharmeasy', '1mg'],
}

export function parsePaymentText(raw) {
  const text = (raw || '').replace(/\s+/g, ' ')
  const low = text.toLowerCase()
  const out = {}

  // Amount: prefer ₹/Rs/INR labelled, else largest plausible number
  const labelled = [...text.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/gi)]
    .map(m => parseFloat(m[1].replaceAll(',', ''))).filter(v => v > 0)
  const plain = [...text.matchAll(/\b([\d,]{3,}(?:\.\d{2})?)\b/g)]
    .map(m => parseFloat(m[1].replaceAll(',', '')))
    .filter(v => v >= 10 && v <= 1000000)
  const amounts = labelled.length ? labelled : plain
  // Transaction amount is usually first labelled amount; balance comes later.
  if (amounts.length) out.amount = Math.round(labelled.length ? labelled[0] : Math.max(...amounts))

  // Merchant category by keyword
  for (const [cat, words] of Object.entries(MERCHANTS)) {
    if (words.some(w => low.includes(w))) { out.merchant = cat; break }
  }
  // Paid-to name (best effort)
  const paidTo = text.match(/(?:paid to|payment to|to|merchant|payee)[:\s]+([A-Za-z][A-Za-z .&]{2,30})/i)
  if (paidTo) out.payee = paidTo[1].trim().replace(/\s+(on|at|via|upi).*$/i, '')

  // Card last 4: ••••1234, xx1234, ending 1234
  const card = text.match(/ending(?: in)?\s*([0-9]{4})\b/i)
    || text.match(/card\s*(?:no\.?)?\s*[:#xX*•\s]*([0-9]{4})\b/i)
    || text.match(/(?:\*{2,}|•{2,}|x{2,})([0-9]{4})\b/i)
  if (card) out.card_last4 = card[1]

  // Hour from time like 2:42 pm / 14:42
  const time = text.match(/\b(1[0-2]|0?[1-9])[:.]([0-5]\d)\s*(am|pm)\b/i)
    || text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/)
  if (time) {
    let h = parseInt(time[1], 10)
    if (time[3]) { const ap = time[3].toLowerCase()
      if (ap === 'pm' && h < 12) h += 12
      if (ap === 'am' && h === 12) h = 0 }
    out.hour = h
  }
  // Status + reference
  if (/(success|successful|completed|paid)/i.test(text)) out.status = 'success'
  if (/(fail|failed|declined|rejected)/i.test(text)) out.status = 'failed'
  const ref = text.match(/(?:upi ref|ref(?:erence)?(?: no\.?| id)?|txn id|transaction id)[:\s#]*([A-Za-z0-9]{6,})/i)
  if (ref) out.reference = ref[1]
  // Whole-details extraction
  const bank = text.match(/\b(HDFC|SBI|ICICI|Axis|Kotak|PNB|Bank of Baroda|Canara|Union Bank|IDFC|Yes Bank|Paytm|PhonePe|Google Pay|GPay|Amazon Pay)\b/i)
  if (bank) out.bank_app = bank[1]
  if (/\bupi\b/i.test(text)) out.mode = 'UPI'
  else if (/net ?banking|imps|neft|rtgs/i.test(text)) out.mode = 'Bank transfer'
  else if (/credit card/i.test(text)) out.mode = 'Credit card'
  else if (/debit card|\bcard\b/i.test(text)) out.mode = 'Debit card'
  else if (/wallet/i.test(text)) out.mode = 'Wallet'
  if (/\b(debited|debit|paid|sent|payment)\b/i.test(text)) out.type = 'Debit / Paid'
  if (/\b(credited|credit|received)\b/i.test(text)) out.type = 'Credit / Received'
  const date = text.match(/\b(\d{1,2}[-\/ ](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[-\/ ]\d{2,4}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})\b/i)
  if (date) out.date = date[1]
  const timeFull = text.match(/\b(\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:am|pm)?)\b/i)
  if (timeFull) out.time = timeFull[1].toUpperCase()
  const from = text.match(/(?:from|sender|debited from)[:\s]+([A-Za-z][A-Za-z .&]{2,30})/i)
  if (from) out.from = from[1].trim()
  const acct = text.match(/(?:a\/c|account|acct)(?:\s*(?:no\.?|number))?[:\s#xX*•]*([0-9]{4})\b/i)
  if (acct) out.account_last4 = acct[1]
  const bal = text.match(/(?:balance|bal|available)[:\s]*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i)
  if (bal) out.balance = Math.round(parseFloat(bal[1].replaceAll(',', '')))
  const upiId = text.match(/\b([a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,})\b/)
  if (upiId) out.upi_id = upiId[1]
  out.raw = text.slice(0, 800)
  return out
}

export async function extractFromScreenshot(file, onProgress) {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng', 1, {
    logger: m => { if (m.status === 'recognizing text' && onProgress)
      onProgress(Math.round(m.progress * 100)) },
  })
  try {
    const { data } = await worker.recognize(file)
    return parsePaymentText(data.text)
  } finally {
    await worker.terminate()
  }
}
// (parser extended in parsePaymentText below via wrapper)
