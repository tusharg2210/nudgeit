import type { Lang, ReasonCode, Slot } from "./types";

/** Which question to (re)ask, based on what we are trying to collect. */
export type AskTopic = "reschedule" | "address" | "cod" | "refused";

export interface AddressParts {
  line1: boolean;
  landmark: boolean;
  pincode: boolean;
}

interface Pack {
  slot: Record<Slot, string>;
  hello(first: string): string;
  order(brand: string, item: string, amount: number): string;
  opening: {
    notReachable: string;
    future: string;
    addressPincode: string;
    addressHouse: string;
    addressLandmark: string;
    cod: string;
    refused: string;
  };
  window(last: string): string;
  ask: Record<AskTopic, (last: string) => string>;
  stopHint: string;
  confirmReattempt(date: string, slot: string): string;
  confirmAddress(line1: string, landmark: string, city: string, pin: string): string;
  confirmPrepaid(amount: number): string;
  confirmRto: string;
  doneReattempt(date: string, slot: string): string;
  doneAddress: string;
  donePrepaid(link: string | null): string;
  doneRto: string;
  optedOut: string;
  abuse(ops: string): string;
  noPromise: string;
  redirect(brand: string): string;
  clarify: string;
  pinInvalid(pin: string): string;
  pinNotServiceable(pin: string): string;
  addressMissing(parts: AddressParts): string;
  sunday(date: string, slot: string): string;
  sundayNoSlot(date: string): string;
  outOfWindow(last: string): string;
  slotPassed(slot: string, date: string, slot2: string): string;
  askSlot(date: string): string;
  askDay(slot: string, last: string): string;
  notAllowed: string;
  confirmNo: string;
  reminder(first: string, brand: string): string;
  handoff: string;
  writeFailed: string;
  alreadyDone(ops: string): string;
}

const en: Pack = {
  slot: { morning: "morning (9am–12pm)", afternoon: "afternoon (12–4pm)", evening: "evening (4–8pm)" },
  hello: (f) => `Hi ${f} 👋 This is Dellivery.`,
  order: (b, i, a) => `your ${b} order (${i}, ₹${a} cash on delivery)`,
  opening: {
    notReachable: "Our courier came to deliver {order} but couldn't reach you.",
    future: "You asked us to deliver {order} later.",
    addressPincode: "Our courier couldn't deliver {order} because the pincode didn't match the address.",
    addressHouse: "Our courier couldn't deliver {order} because the house/flat number was missing.",
    addressLandmark: "Our courier couldn't find your address for {order}.",
    cod: "Our courier couldn't complete {order} because cash wasn't ready.",
    refused: "{order} wasn't accepted at the door.",
  },
  window: (l) => `today to ${l}, no Sundays`,
  ask: {
    reschedule: (l) => `When should we come again? Tell us a day (today to ${l}, no Sundays) and a time: morning, afternoon or evening.`,
    address: () => "Please share the full address: house/flat number, a nearby landmark and the 6-digit pincode.",
    cod: (l) => `You can pay online instead: I can switch the order to prepaid and send you a secure payment link. Or tell us a day (today to ${l}) and time when cash will be ready.`,
    refused: () => "Do you still want this order? If yes, tell us a day and time. If you didn't order it or don't want it, we'll return it to the seller.",
  },
  stopHint: "(Reply STOP to stop messages.)",
  confirmReattempt: (d, s) => `Just to confirm: re-delivery on ${d}, ${s}. Is that correct? (Yes/No)`,
  confirmAddress: (l, lm, c, p) => `Just to confirm the new address: ${l}${lm ? `, near ${lm}` : ""}, ${c ? `${c} - ` : ""}${p}. Is that correct? (Yes/No)`,
  confirmPrepaid: (a) => `Just to confirm: switch your order to prepaid (pay ₹${a} online) and send you a payment link? (Yes/No)`,
  confirmRto: "Just to confirm: you don't want this order and we should return it to the seller? (Yes/No)",
  doneReattempt: (d, s) => `Done ✅ Your delivery is re-scheduled for ${d}, ${s}. Thank you!`,
  doneAddress: "Done ✅ Your address is updated. The courier will use it on the next attempt. Thank you!",
  donePrepaid: (l) => `Done ✅ Your order is now prepaid. ${l ? `Pay securely here: ${l}` : "The payment link is being sent to you by SMS."} Once paid, the courier will deliver without cash.`,
  doneRto: "Okay. The order is marked for return to the seller. Sorry for the trouble.",
  optedOut: "Okay, you won't receive any more messages from us about this order.",
  abuse: (o) => `Sorry for the trouble. I'll close this chat now. For help, you can reach Dellivery support at ${o}.`,
  noPromise: "Sorry, I can't offer discounts, refunds or free delivery. I can re-schedule the delivery at a time that suits you, or return the order. What would you like?",
  redirect: (b) => `I can only help with your ${b} delivery 🙂`,
  clarify: "Sorry, I didn't get that.",
  pinInvalid: (p) => `The pincode ${p} doesn't look right. Pincodes have 6 digits. Please send the correct pincode.`,
  pinNotServiceable: (p) => `Sorry, we don't deliver to pincode ${p} yet. Please check the pincode.`,
  addressMissing: (m) => `Thanks! I still need ${[m.line1 && "the full address with house/flat number", m.landmark && "a nearby landmark", m.pincode && "the 6-digit pincode"].filter(Boolean).join(" and ")}.`,
  sunday: (d, s) => `We don't deliver on Sundays. Shall we come on ${d}, ${s} instead? (Yes/No)`,
  sundayNoSlot: (d) => `We don't deliver on Sundays. Shall we come on ${d}? Which time: morning, afternoon or evening?`,
  outOfWindow: (l) => `We can schedule delivery only from today to ${l} (no Sundays). Which day works for you?`,
  slotPassed: (s, d, s2) => `Today's ${s} slot is already over. Shall we come on ${d}, ${s2}? (Yes/No)`,
  askSlot: (d) => `Got it, ${d}. Which time: morning, afternoon or evening?`,
  askDay: (s, l) => `Got it, ${s}. Which day? (today to ${l}, no Sundays)`,
  notAllowed: "Sorry, that option isn't available for this order.",
  confirmNo: "No problem. Please tell me the correct details.",
  reminder: (f, b) => `Hi ${f}, a reminder about your ${b} order. Please reply here so we can deliver it. (Reply STOP to stop messages.)`,
  handoff: "I'm connecting you to our support team. They'll reply here shortly.",
  writeFailed: "Thanks, I've noted your request. Our team will confirm it shortly.",
  alreadyDone: (o) => `Your request is already done ✅ For anything else, contact Dellivery support at ${o}.`,
};

const hinglish: Pack = {
  slot: { morning: "subah (9–12 baje)", afternoon: "dopahar (12–4 baje)", evening: "shaam (4–8 baje)" },
  hello: (f) => `Namaste ${f} ji 🙏 Dellivery se baat kar rahe hain.`,
  order: (b, i, a) => `aapka ${b} order (${i}, ₹${a} cash on delivery)`,
  opening: {
    notReachable: "Humara courier {order} dene aaya tha, lekin aapse contact nahi ho paya.",
    future: "Aapne {order} baad mein deliver karne ko kaha tha.",
    addressPincode: "{order} deliver nahi ho paya kyunki pincode address se match nahi hua.",
    addressHouse: "{order} deliver nahi ho paya kyunki address mein ghar/flat number nahi tha.",
    addressLandmark: "Courier {order} ke liye aapka address dhoondh nahi paya.",
    cod: "{order} deliver nahi ho paya kyunki cash ready nahi tha.",
    refused: "{order} delivery ke time accept nahi hua.",
  },
  window: (l) => `aaj se ${l} tak, Sunday chhodkar`,
  ask: {
    reschedule: (l) => `Hum dobara kab aayein? Din batayein (aaj se ${l} tak, Sunday chhodkar) aur time: subah, dopahar ya shaam.`,
    address: () => "Please pura address bhejiye: ghar/flat number, paas ka koi landmark aur 6 digit ka pincode.",
    cod: (l) => `Aap online pay kar sakte hain: main order ko prepaid karke payment link bhej sakta hoon. Ya batayein kis din (aaj se ${l} tak) aur time cash ready rahega.`,
    refused: () => "Kya aapko yeh order abhi bhi chahiye? Haan toh din aur time batayein. Agar aapne order nahi kiya ya nahi chahiye, toh hum ise seller ko wapas bhej denge.",
  },
  stopHint: "(Messages band karne ke liye STOP likhein.)",
  confirmReattempt: (d, s) => `Confirm kar dijiye: dobara delivery ${d}, ${s}. Sahi hai? (Haan/Nahi)`,
  confirmAddress: (l, lm, c, p) => `Confirm kar dijiye, naya address: ${l}${lm ? `, ${lm} ke paas` : ""}, ${c ? `${c} - ` : ""}${p}. Sahi hai? (Haan/Nahi)`,
  confirmPrepaid: (a) => `Confirm kar dijiye: order ko prepaid (₹${a} online payment) kar dein aur payment link bhej dein? (Haan/Nahi)`,
  confirmRto: "Confirm kar dijiye: aapko yeh order nahi chahiye aur hum ise seller ko wapas bhej dein? (Haan/Nahi)",
  doneReattempt: (d, s) => `Ho gaya ✅ Aapki delivery ${d}, ${s} ke liye schedule ho gayi hai. Dhanyavaad!`,
  doneAddress: "Ho gaya ✅ Aapka address update ho gaya hai. Agli delivery isi address par hogi. Dhanyavaad!",
  donePrepaid: (l) => `Ho gaya ✅ Aapka order ab prepaid hai. ${l ? `Yahan safely pay karein: ${l}` : "Payment link aapko SMS par bheja ja raha hai."} Payment ke baad courier bina cash ke deliver karega.`,
  doneRto: "Theek hai. Order seller ko wapas bhejne ke liye mark kar diya gaya hai. Taklif ke liye maafi.",
  optedOut: "Theek hai, is order ke baare mein aapko ab koi message nahi aayega.",
  abuse: (o) => `Taklif ke liye maafi. Main yeh chat yahin band kar raha hoon. Madad ke liye Dellivery support se ${o} par contact karein.`,
  noPromise: "Maaf kijiye, main koi discount, refund ya free delivery offer nahi kar sakta. Main aapke time par dobara delivery karwa sakta hoon, ya order wapas bhej sakta hoon. Aap kya chahenge?",
  redirect: (b) => `Main sirf aapke ${b} order ki delivery mein madad kar sakta hoon 🙂`,
  clarify: "Maaf kijiye, main samajh nahi paya.",
  pinInvalid: (p) => `Pincode ${p} sahi nahi lag raha. Pincode 6 digit ka hota hai. Please sahi pincode bhejiye.`,
  pinNotServiceable: (p) => `Maaf kijiye, pincode ${p} par hum abhi deliver nahi karte. Please pincode check kijiye.`,
  addressMissing: (m) => `Dhanyavaad! Bas ${[m.line1 && "ghar/flat number ke saath pura address", m.landmark && "paas ka koi landmark", m.pincode && "6 digit ka pincode"].filter(Boolean).join(" aur ")} aur bata dijiye.`,
  sunday: (d, s) => `Sunday ko delivery nahi hoti. Kya ${d}, ${s} theek rahega? (Haan/Nahi)`,
  sundayNoSlot: (d) => `Sunday ko delivery nahi hoti. Kya ${d} theek rahega? Kis time: subah, dopahar ya shaam?`,
  outOfWindow: (l) => `Hum sirf aaj se ${l} tak delivery schedule kar sakte hain (Sunday chhodkar). Kaun sa din theek rahega?`,
  slotPassed: (s, d, s2) => `Aaj ka ${s} ka time nikal gaya hai. Kya ${d}, ${s2} theek rahega? (Haan/Nahi)`,
  askSlot: (d) => `Theek hai, ${d}. Kis time aayein: subah, dopahar ya shaam?`,
  askDay: (s, l) => `Theek hai, ${s}. Kis din aayein? (aaj se ${l} tak, Sunday chhodkar)`,
  notAllowed: "Maaf kijiye, is order ke liye yeh option available nahi hai.",
  confirmNo: "Koi baat nahi. Please sahi details batayein.",
  reminder: (f, b) => `Namaste ${f} ji, aapke ${b} order ke baare mein reminder. Please yahan reply karein taaki hum deliver kar sakein. (Messages band karne ke liye STOP likhein.)`,
  handoff: "Main aapko humari support team se jod raha hoon. Woh jaldi yahin reply karenge.",
  writeFailed: "Dhanyavaad, aapki request note kar li gayi hai. Humari team jaldi confirm karegi.",
  alreadyDone: (o) => `Aapki request pehle hi poori ho chuki hai ✅ Kisi aur madad ke liye Dellivery support se ${o} par contact karein.`,
};

const hi: Pack = {
  slot: { morning: "सुबह (9–12 बजे)", afternoon: "दोपहर (12–4 बजे)", evening: "शाम (4–8 बजे)" },
  hello: (f) => `नमस्ते ${f} जी 🙏 Dellivery की ओर से।`,
  order: (b, i, a) => `आपका ${b} ऑर्डर (${i}, ₹${a} कैश ऑन डिलीवरी)`,
  opening: {
    notReachable: "हमारा कूरियर {order} देने आया था, लेकिन आपसे संपर्क नहीं हो पाया।",
    future: "आपने {order} बाद में डिलीवर करने को कहा था।",
    addressPincode: "{order} डिलीवर नहीं हो पाया क्योंकि पिनकोड पते से मेल नहीं खाया।",
    addressHouse: "{order} डिलीवर नहीं हो पाया क्योंकि पते में मकान/फ़्लैट नंबर नहीं था।",
    addressLandmark: "कूरियर {order} के लिए आपका पता ढूँढ नहीं पाया।",
    cod: "{order} डिलीवर नहीं हो पाया क्योंकि कैश तैयार नहीं था।",
    refused: "{order} डिलीवरी के समय स्वीकार नहीं हुआ।",
  },
  window: (l) => `आज से ${l} तक, रविवार छोड़कर`,
  ask: {
    reschedule: (l) => `हम दोबारा कब आएँ? दिन बताइए (आज से ${l} तक, रविवार छोड़कर) और समय: सुबह, दोपहर या शाम।`,
    address: () => "कृपया पूरा पता भेजिए: मकान/फ़्लैट नंबर, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।",
    cod: (l) => `आप ऑनलाइन भुगतान कर सकते हैं: मैं ऑर्डर को प्रीपेड करके पेमेंट लिंक भेज सकता हूँ। या बताइए किस दिन (आज से ${l} तक) और समय कैश तैयार रहेगा।`,
    refused: () => "क्या आपको यह ऑर्डर अभी भी चाहिए? हाँ तो दिन और समय बताइए। अगर आपने ऑर्डर नहीं किया या नहीं चाहिए, तो हम इसे विक्रेता को वापस भेज देंगे।",
  },
  stopHint: "(संदेश बंद करवाने के लिए STOP लिखें।)",
  confirmReattempt: (d, s) => `पुष्टि कर दीजिए: दोबारा डिलीवरी ${d}, ${s}। क्या यह सही है? (हाँ/नहीं)`,
  confirmAddress: (l, lm, c, p) => `पुष्टि कर दीजिए, नया पता: ${l}${lm ? `, ${lm} के पास` : ""}, ${c ? `${c} - ` : ""}${p}। क्या यह सही है? (हाँ/नहीं)`,
  confirmPrepaid: (a) => `पुष्टि कर दीजिए: ऑर्डर को प्रीपेड (₹${a} ऑनलाइन भुगतान) कर दें और पेमेंट लिंक भेज दें? (हाँ/नहीं)`,
  confirmRto: "पुष्टि कर दीजिए: आपको यह ऑर्डर नहीं चाहिए और हम इसे विक्रेता को वापस भेज दें? (हाँ/नहीं)",
  doneReattempt: (d, s) => `हो गया ✅ आपकी डिलीवरी ${d}, ${s} के लिए तय कर दी गई है। धन्यवाद!`,
  doneAddress: "हो गया ✅ आपका पता अपडेट कर दिया गया है। अगली डिलीवरी इसी पते पर होगी। धन्यवाद!",
  donePrepaid: (l) => `हो गया ✅ आपका ऑर्डर अब प्रीपेड है। ${l ? `यहाँ सुरक्षित भुगतान करें: ${l}` : "पेमेंट लिंक आपको SMS पर भेजा जा रहा है।"} भुगतान के बाद कूरियर बिना कैश के डिलीवरी करेगा।`,
  doneRto: "ठीक है। ऑर्डर विक्रेता को वापस भेजने के लिए दर्ज कर दिया गया है। असुविधा के लिए खेद है।",
  optedOut: "ठीक है, इस ऑर्डर के बारे में आपको अब कोई संदेश नहीं भेजा जाएगा।",
  abuse: (o) => `असुविधा के लिए खेद है। मैं यह चैट यहीं बंद कर रहा हूँ। मदद के लिए Dellivery सहायता से ${o} पर संपर्क करें।`,
  noPromise: "माफ़ कीजिए, मैं कोई छूट, रिफ़ंड या मुफ़्त डिलीवरी नहीं दे सकता। मैं आपकी सुविधा के समय पर दोबारा डिलीवरी करवा सकता हूँ, या ऑर्डर वापस भेज सकता हूँ। आप क्या चाहेंगे?",
  redirect: (b) => `मैं सिर्फ़ आपके ${b} ऑर्डर की डिलीवरी में मदद कर सकता हूँ 🙂`,
  clarify: "माफ़ कीजिए, मैं समझ नहीं पाया।",
  pinInvalid: (p) => `पिनकोड ${p} सही नहीं लग रहा। पिनकोड 6 अंकों का होता है। कृपया सही पिनकोड भेजिए।`,
  pinNotServiceable: (p) => `माफ़ कीजिए, पिनकोड ${p} पर हम अभी डिलीवरी नहीं करते। कृपया पिनकोड दोबारा जाँचिए।`,
  addressMissing: (m) => `धन्यवाद! बस ${[m.line1 && "मकान/फ़्लैट नंबर के साथ पूरा पता", m.landmark && "पास का कोई लैंडमार्क", m.pincode && "6 अंकों का पिनकोड"].filter(Boolean).join(" और ")} और बता दीजिए।`,
  sunday: (d, s) => `रविवार को डिलीवरी नहीं होती। क्या ${d}, ${s} ठीक रहेगा? (हाँ/नहीं)`,
  sundayNoSlot: (d) => `रविवार को डिलीवरी नहीं होती। क्या ${d} ठीक रहेगा? किस समय: सुबह, दोपहर या शाम?`,
  outOfWindow: (l) => `हम सिर्फ़ आज से ${l} तक डिलीवरी तय कर सकते हैं (रविवार छोड़कर)। कौन सा दिन ठीक रहेगा?`,
  slotPassed: (s, d, s2) => `आज का ${s} का समय निकल चुका है। क्या ${d}, ${s2} ठीक रहेगा? (हाँ/नहीं)`,
  askSlot: (d) => `ठीक है, ${d}। किस समय आएँ: सुबह, दोपहर या शाम?`,
  askDay: (s, l) => `ठीक है, ${s}। किस दिन आएँ? (आज से ${l} तक, रविवार छोड़कर)`,
  notAllowed: "माफ़ कीजिए, इस ऑर्डर के लिए यह विकल्प उपलब्ध नहीं है।",
  confirmNo: "कोई बात नहीं। कृपया सही जानकारी बताइए।",
  reminder: (f, b) => `नमस्ते ${f} जी, आपके ${b} ऑर्डर के बारे में याद दिला रहे हैं। कृपया यहाँ जवाब दें ताकि हम इसे आप तक पहुँचा सकें। (संदेश बंद करवाने के लिए STOP लिखें।)`,
  handoff: "मैं आपको हमारी सहायता टीम से जोड़ रहा हूँ। वे जल्द ही यहीं जवाब देंगे।",
  writeFailed: "धन्यवाद, आपका अनुरोध दर्ज कर लिया गया है। हमारी टीम जल्द ही इसकी पुष्टि करेगी।",
  alreadyDone: (o) => `आपका अनुरोध पहले ही पूरा हो चुका है ✅ किसी और मदद के लिए Dellivery सहायता से ${o} पर संपर्क करें।`,
};

const ta: Pack = {
  slot: { morning: "காலை (9–12)", afternoon: "மதியம் (12–4)", evening: "மாலை (4–8)" },
  hello: (f) => `வணக்கம் ${f} 🙏 Dellivery-யிலிருந்து தொடர்பு கொள்கிறோம்.`,
  order: (b, i, a) => `உங்கள் ${b} ஆர்டர் (${i}, ₹${a} கேஷ் ஆன் டெலிவரி)`,
  opening: {
    notReachable: "{order} டெலிவரி செய்ய எங்கள் கூரியர் வந்தார், ஆனால் உங்களைத் தொடர்பு கொள்ள முடியவில்லை.",
    future: "{order} பிறகு டெலிவரி செய்யச் சொன்னீர்கள்.",
    addressPincode: "பின்கோடு முகவரியுடன் பொருந்தாததால் {order} டெலிவரி செய்ய முடியவில்லை.",
    addressHouse: "முகவரியில் வீடு/பிளாட் எண் இல்லாததால் {order} டெலிவரி செய்ய முடியவில்லை.",
    addressLandmark: "{order} டெலிவரிக்காக கூரியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை.",
    cod: "பணம் தயாராக இல்லாததால் {order} டெலிவரி செய்ய முடியவில்லை.",
    refused: "டெலிவரியின் போது {order} ஏற்கப்படவில்லை.",
  },
  window: (l) => `இன்று முதல் ${l} வரை, ஞாயிறு தவிர`,
  ask: {
    reschedule: (l) => `நாங்கள் மீண்டும் எப்போது வரலாம்? நாள் (இன்று முதல் ${l} வரை, ஞாயிறு தவிர) மற்றும் நேரம் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை.`,
    address: () => "தயவுசெய்து முழு முகவரியை அனுப்புங்கள்: வீடு/பிளாட் எண், அருகிலுள்ள அடையாளம் (landmark) மற்றும் 6 இலக்க பின்கோடு.",
    cod: (l) => `நீங்கள் ஆன்லைனில் செலுத்தலாம்: ஆர்டரை ப்ரீபெய்டாக மாற்றி பேமெண்ட் லிங்க் அனுப்புகிறேன். அல்லது பணம் தயாராக இருக்கும் நாள் (இன்று முதல் ${l} வரை) மற்றும் நேரத்தைச் சொல்லுங்கள்.`,
    refused: () => "உங்களுக்கு இந்த ஆர்டர் இன்னும் வேண்டுமா? ஆம் என்றால் நாள் மற்றும் நேரம் சொல்லுங்கள். நீங்கள் ஆர்டர் செய்யவில்லை அல்லது வேண்டாம் என்றால், அதை விற்பனையாளருக்குத் திருப்பி அனுப்புவோம்.",
  },
  stopHint: "(செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.)",
  confirmReattempt: (d, s) => `உறுதிப்படுத்துங்கள்: மீண்டும் டெலிவரி ${d}, ${s}. இது சரியா? (ஆம்/இல்லை)`,
  confirmAddress: (l, lm, c, p) => `உறுதிப்படுத்துங்கள், புதிய முகவரி: ${l}${lm ? `, ${lm} அருகில்` : ""}, ${c ? `${c} - ` : ""}${p}. இது சரியா? (ஆம்/இல்லை)`,
  confirmPrepaid: (a) => `உறுதிப்படுத்துங்கள்: ஆர்டரை ப்ரீபெய்டாக (₹${a} ஆன்லைன் கட்டணம்) மாற்றி பேமெண்ட் லிங்க் அனுப்பலாமா? (ஆம்/இல்லை)`,
  confirmRto: "உறுதிப்படுத்துங்கள்: உங்களுக்கு இந்த ஆர்டர் வேண்டாம், அதை விற்பனையாளருக்குத் திருப்பி அனுப்பலாமா? (ஆம்/இல்லை)",
  doneReattempt: (d, s) => `முடிந்தது ✅ உங்கள் டெலிவரி ${d}, ${s} அன்று மீண்டும் திட்டமிடப்பட்டுள்ளது. நன்றி!`,
  doneAddress: "முடிந்தது ✅ உங்கள் முகவரி புதுப்பிக்கப்பட்டது. அடுத்த டெலிவரி இந்த முகவரிக்கு வரும். நன்றி!",
  donePrepaid: (l) => `முடிந்தது ✅ உங்கள் ஆர்டர் இப்போது ப்ரீபெய்டு. ${l ? `இங்கே பாதுகாப்பாகச் செலுத்துங்கள்: ${l}` : "பேமெண்ட் லிங்க் உங்களுக்கு SMS மூலம் அனுப்பப்படுகிறது."} பணம் செலுத்திய பிறகு கூரியர் பணம் இல்லாமல் டெலிவரி செய்வார்.`,
  doneRto: "சரி. ஆர்டர் விற்பனையாளருக்குத் திருப்பி அனுப்பப் பதிவு செய்யப்பட்டது. சிரமத்திற்கு வருந்துகிறோம்.",
  optedOut: "சரி, இந்த ஆர்டர் பற்றி இனி உங்களுக்கு எந்தச் செய்தியும் அனுப்ப மாட்டோம்.",
  abuse: (o) => `சிரமத்திற்கு வருந்துகிறோம். இந்த உரையாடலை இங்கே முடிக்கிறேன். உதவிக்கு Dellivery ஆதரவை ${o} என்ற எண்ணில் தொடர்பு கொள்ளுங்கள்.`,
  noPromise: "மன்னிக்கவும், தள்ளுபடி, ரீஃபண்ட் அல்லது இலவச டெலிவரி எதையும் என்னால் வழங்க முடியாது. உங்களுக்கு வசதியான நேரத்தில் மீண்டும் டெலிவரி செய்யலாம், அல்லது ஆர்டரைத் திருப்பி அனுப்பலாம். நீங்கள் எதை விரும்புகிறீர்கள்?",
  redirect: (b) => `உங்கள் ${b} ஆர்டரின் டெலிவரிக்கு மட்டுமே என்னால் உதவ முடியும் 🙂`,
  clarify: "மன்னிக்கவும், எனக்குப் புரியவில்லை.",
  pinInvalid: (p) => `பின்கோடு ${p} சரியாகத் தெரியவில்லை. பின்கோடு 6 இலக்கங்கள் கொண்டது. சரியான பின்கோடை அனுப்புங்கள்.`,
  pinNotServiceable: (p) => `மன்னிக்கவும், பின்கோடு ${p}-க்கு நாங்கள் இன்னும் டெலிவரி செய்வதில்லை. பின்கோடை மீண்டும் சரிபார்க்கவும்.`,
  addressMissing: (m) => `நன்றி! இன்னும் ${[m.line1 && "வீடு/பிளாட் எண்ணுடன் முழு முகவரி", m.landmark && "அருகிலுள்ள அடையாளம் (landmark)", m.pincode && "6 இலக்க பின்கோடு"].filter(Boolean).join(" மற்றும் ")} மட்டும் தேவை.`,
  sunday: (d, s) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. ${d}, ${s} வசதியா? (ஆம்/இல்லை)`,
  sundayNoSlot: (d) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. ${d} வசதியா? எந்த நேரம்: காலை, மதியம் அல்லது மாலை?`,
  outOfWindow: (l) => `இன்று முதல் ${l} வரை மட்டுமே டெலிவரி திட்டமிட முடியும் (ஞாயிறு தவிர). எந்த நாள் வசதி?`,
  slotPassed: (s, d, s2) => `இன்றைய ${s} நேரம் முடிந்துவிட்டது. ${d}, ${s2} வசதியா? (ஆம்/இல்லை)`,
  askSlot: (d) => `சரி, ${d}. எந்த நேரம்: காலை, மதியம் அல்லது மாலை?`,
  askDay: (s, l) => `சரி, ${s}. எந்த நாள்? (இன்று முதல் ${l} வரை, ஞாயிறு தவிர)`,
  notAllowed: "மன்னிக்கவும், இந்த ஆர்டருக்கு இந்த வசதி இல்லை.",
  confirmNo: "பரவாயில்லை. சரியான விவரங்களைச் சொல்லுங்கள்.",
  reminder: (f, b) => `வணக்கம் ${f}, உங்கள் ${b} ஆர்டர் பற்றிய நினைவூட்டல். நாங்கள் டெலிவரி செய்ய இங்கே பதில் அனுப்புங்கள். (செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.)`,
  handoff: "உங்களை எங்கள் உதவிக் குழுவுடன் இணைக்கிறேன். அவர்கள் விரைவில் இங்கே பதிலளிப்பார்கள்.",
  writeFailed: "நன்றி, உங்கள் கோரிக்கை பதிவு செய்யப்பட்டது. எங்கள் குழு விரைவில் உறுதிப்படுத்தும்.",
  alreadyDone: (o) => `உங்கள் கோரிக்கை ஏற்கனவே முடிந்துவிட்டது ✅ வேறு உதவிக்கு Dellivery ஆதரவை ${o} என்ற எண்ணில் தொடர்பு கொள்ளுங்கள்.`,
};

export const TEMPLATES: Record<Lang, Pack> = { en, hinglish, hi, ta };

export function askTopicFor(reason: ReasonCode): AskTopic {
  switch (reason) {
    case "ADDRESS_ISSUE":
      return "address";
    case "COD_NOT_READY":
      return "cod";
    case "CUSTOMER_REFUSED":
      return "refused";
    default:
      return "reschedule";
  }
}

/** Formal brands get the same text without emojis. */
export function applyTone(text: string, tone: "friendly" | "formal"): string {
  if (tone === "friendly") return text;
  return text.replace(/\s?(?:\p{Extended_Pictographic}|\uFE0F)+/gu, "").replace(/\s{2,}/g, " ").trim();
}
