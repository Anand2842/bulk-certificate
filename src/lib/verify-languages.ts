import type { offerReasons } from "./scan-offer";
import { dateLocale, type LanguageCode } from "../../supabase/functions/_shared/languages.ts";

export { fillText, isSignedOff, languages, shownLanguage, type LanguageCode } from "../../supabase/functions/_shared/languages.ts";

type Message = { title: string; text: string };
export type VerifyText = {
  pageTitle: string; intro: string; codeLabel: string; verify: string; retry: string; linkedIn: string; problem: string; verifiedBy: string; compare: string;
  results: Record<"active" | "revoked" | "ended" | "expired" | "reissued" | "notFound" | "tooMany" | "offline", Message>;
  rows: Record<"issuedTo" | "issuedBy" | "issuedOn" | "validUntil" | "codeNumber" | "status", string>;
  states: Record<"active" | "revoked", string>;
  offer: Record<"from" | "name" | "mobile" | "consent" | "send" | "sent" | "hide" | "report" | "details" | "more" | "call" | "starts" | "renew" | "renewLine"
    | "introduction" | "join" | "introductionPlain" | "failed" | "wrong" | "anything" | "thanks", string> & { reasons: Record<keyof typeof offerReasons, string> };
};

/** `ended` and `expired` are one result to a visitor, so each language writes it once. */
type Written = Omit<VerifyText, "results"> & { results: Omit<VerifyText["results"], "expired"> };

const written: Record<LanguageCode, Written> = {
  en: {
    pageTitle: "Verify a certificate", codeLabel: "Code number or verification code", verify: "Verify", retry: "Retry",
    intro: "Enter the code number, or scan the QR code on the certificate.",
    linkedIn: "Is this your certificate? Add it to LinkedIn", verifiedBy: "Verification by",
    problem: "Is something wrong on this certificate? Only {issuer} can change it, so please ask them.",
    compare: "Check that the name, issuer, dates and code number here match the certificate you were given. If anything is different, ask the issuer.",
    results: {
      active: { title: "Record found — compare details", text: "This code matches a record from the issuer." },
      revoked: { title: "Certificate revoked", text: "The issuer has withdrawn this certificate." },
      ended: { title: "Validity ended", text: "The validity of this certificate has ended. The record remains with the issuer." },
      reissued: { title: "Certificate reissued", text: "This certificate was replaced. Ask the issuer for the current certificate." },
      notFound: { title: "We cannot verify this certificate", text: "This code does not match a Qertiva record. Check the code and scan again, or ask the issuer to confirm the certificate directly." },
      tooMany: { title: "Too many codes tried", text: "Many codes from this connection did not match a record. Wait ten minutes, or scan the QR code on the certificate, which still works." },
      offline: { title: "Connection problem", text: "Check your connection and try again." },
    },
    rows: { issuedTo: "Issued to", issuedBy: "Issued by", issuedOn: "Issued on", validUntil: "Valid until", codeNumber: "Code number", status: "Status" },
    states: { active: "Active", revoked: "Revoked" },
    offer: { from: "From {issuer}", name: "Your name", mobile: "Mobile number", consent: "I agree that {issuer} may contact me about this", send: "Send", sent: "Sent", hide: "Hide", report: "Report this offer",
      details: "Ask for details", more: "Find out more", call: "Call", starts: "Starts {date}", renew: "Request renewal", renewLine: "Ask {issuer} to renew this certificate. It stays verifiable either way.", introduction: "Issue certificates like this with Qertiva. {count} free every year, QR verification included.", join: "Create a free account", introductionPlain: "Issue certificates like this. {count} free every year, QR verification included.", failed: "Could not send. Try again.", wrong: "What is wrong?", anything: "Anything to add?", thanks: "Thank you. We will look at it.",
      reasons: { false_promise: "It promises something false", not_a_course: "It has nothing to do with this certificate", offensive: "It is offensive", pretends_to_be_someone: "It pretends to be someone else", other: "Something else" } },
  },
  hi: {
    pageTitle: "प्रमाणपत्र सत्यापित करें", codeLabel: "कोड नंबर या सत्यापन कोड", verify: "सत्यापित करें", retry: "फिर कोशिश करें",
    intro: "कोड नंबर डालें, या प्रमाणपत्र पर छपा QR कोड स्कैन करें।",
    linkedIn: "क्या यह आपका प्रमाणपत्र है? इसे LinkedIn पर जोड़ें", verifiedBy: "सत्यापन:",
    problem: "क्या इस प्रमाणपत्र में कुछ गलत है? इसे केवल {issuer} बदल सकता है, इसलिए कृपया उनसे पूछें।",
    compare: "जाँचें कि यहाँ दिया गया नाम, जारीकर्ता, तारीखें और कोड नंबर आपके पास मौजूद प्रमाणपत्र से मेल खाते हैं। कुछ भी अलग हो, तो जारीकर्ता से पूछें।",
    results: {
      active: { title: "रिकॉर्ड मिला — विवरण मिलाकर देखें", text: "यह कोड जारीकर्ता के रिकॉर्ड से मेल खाता है।" },
      revoked: { title: "प्रमाणपत्र रद्द किया गया", text: "जारीकर्ता ने यह प्रमाणपत्र वापस ले लिया है।" },
      ended: { title: "वैधता समाप्त", text: "इस प्रमाणपत्र की वैधता समाप्त हो गई है। इसका रिकॉर्ड जारीकर्ता के पास है।" },
      reissued: { title: "प्रमाणपत्र दोबारा जारी किया गया", text: "इस प्रमाणपत्र की जगह नया प्रमाणपत्र जारी हुआ है। नए प्रमाणपत्र के लिए जारीकर्ता से पूछें।" },
      notFound: { title: "हम इस प्रमाणपत्र को सत्यापित नहीं कर सके", text: "यह कोड Qertiva के किसी रिकॉर्ड से मेल नहीं खाता। कोड जाँचकर फिर से स्कैन करें, या सीधे जारीकर्ता से पुष्टि करें।" },
      tooMany: { title: "बहुत सारे कोड आज़माए गए", text: "इस कनेक्शन से डाले गए कई कोड किसी रिकॉर्ड से मेल नहीं खाए। दस मिनट रुकें, या प्रमाणपत्र का QR कोड स्कैन करें। वह अब भी काम करता है।" },
      offline: { title: "कनेक्शन की समस्या", text: "अपना इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।" },
    },
    rows: { issuedTo: "किसे जारी किया गया", issuedBy: "जारीकर्ता", issuedOn: "जारी करने की तारीख", validUntil: "वैधता की अंतिम तारीख", codeNumber: "कोड नंबर", status: "स्थिति" },
    states: { active: "मान्य", revoked: "रद्द" },
    offer: { from: "{issuer} की ओर से", name: "आपका नाम", mobile: "मोबाइल नंबर", consent: "मैं सहमत हूँ कि {issuer} इस बारे में मुझसे संपर्क कर सकता है", send: "भेजें", sent: "भेज दिया गया", hide: "छिपाएँ", report: "इस ऑफ़र की शिकायत करें",
      details: "जानकारी माँगें", more: "और जानें", call: "कॉल करें", starts: "शुरुआत: {date}", renew: "नवीनीकरण का अनुरोध करें", renewLine: "{issuer} से इस प्रमाणपत्र का नवीनीकरण करने को कहें। दोनों स्थितियों में इसे सत्यापित किया जा सकेगा।", introduction: "Qertiva से ऐसे प्रमाणपत्र जारी करें। हर साल {count} मुफ़्त, QR सत्यापन के साथ।", join: "मुफ़्त खाता बनाएँ", introductionPlain: "ऐसे प्रमाणपत्र जारी करें। हर साल {count} मुफ़्त, QR सत्यापन के साथ।", failed: "भेजा नहीं जा सका। फिर कोशिश करें।", wrong: "क्या गलत है?", anything: "कुछ और बताना चाहेंगे?", thanks: "धन्यवाद। हम इसे देखेंगे।",
      reasons: { false_promise: "यह झूठा वादा करता है", not_a_course: "इसका इस प्रमाणपत्र से कोई संबंध नहीं है", offensive: "यह आपत्तिजनक है", pretends_to_be_someone: "यह किसी और के नाम का इस्तेमाल करता है", other: "कुछ और" } },
  },
  mr: {
    pageTitle: "प्रमाणपत्र पडताळा", codeLabel: "कोड क्रमांक किंवा पडताळणी कोड", verify: "पडताळा", retry: "पुन्हा प्रयत्न करा",
    intro: "कोड क्रमांक टाका, किंवा प्रमाणपत्रावरील QR कोड स्कॅन करा.",
    linkedIn: "हे तुमचे प्रमाणपत्र आहे का? ते LinkedIn वर जोडा", verifiedBy: "पडताळणी:",
    problem: "या प्रमाणपत्रात काही चूक आहे का? ते फक्त {issuer} बदलू शकतात, म्हणून कृपया त्यांना विचारा.",
    compare: "येथील नाव, जारीकर्ता, तारखा आणि कोड क्रमांक तुमच्याकडील प्रमाणपत्राशी जुळतात का ते तपासा. काही वेगळे असल्यास जारीकर्त्याला विचारा.",
    results: {
      active: { title: "नोंद सापडली — तपशील जुळवून पाहा", text: "हा कोड जारीकर्त्याच्या नोंदीशी जुळतो." },
      revoked: { title: "प्रमाणपत्र रद्द केले आहे", text: "जारीकर्त्याने हे प्रमाणपत्र मागे घेतले आहे." },
      ended: { title: "वैधता संपली", text: "या प्रमाणपत्राची वैधता संपली आहे. त्याची नोंद जारीकर्त्याकडे आहे." },
      reissued: { title: "प्रमाणपत्र पुन्हा जारी केले आहे", text: "या प्रमाणपत्राऐवजी नवीन प्रमाणपत्र दिले आहे. सध्याच्या प्रमाणपत्रासाठी जारीकर्त्याशी संपर्क साधा." },
      notFound: { title: "आम्ही हे प्रमाणपत्र पडताळू शकलो नाही", text: "हा कोड Qertiva च्या कोणत्याही नोंदीशी जुळत नाही. कोड तपासून पुन्हा स्कॅन करा, किंवा थेट जारीकर्त्याकडे खात्री करा." },
      tooMany: { title: "खूप कोड वापरून पाहिले", text: "या कनेक्शनवरून दिलेले अनेक कोड कोणत्याही नोंदीशी जुळले नाहीत. दहा मिनिटे थांबा, किंवा प्रमाणपत्रावरील QR कोड स्कॅन करा. तो अजूनही चालतो." },
      offline: { title: "कनेक्शनमध्ये अडचण", text: "तुमचे इंटरनेट कनेक्शन तपासा आणि पुन्हा प्रयत्न करा." },
    },
    rows: { issuedTo: "कोणाला दिले", issuedBy: "जारीकर्ता", issuedOn: "दिल्याची तारीख", validUntil: "वैधतेची अंतिम तारीख", codeNumber: "कोड क्रमांक", status: "स्थिती" },
    states: { active: "वैध", revoked: "रद्द" },
    offer: { from: "{issuer} यांच्याकडून", name: "तुमचे नाव", mobile: "मोबाईल नंबर", consent: "{issuer} यांनी याबाबत माझ्याशी संपर्क साधण्यास माझी संमती आहे", send: "पाठवा", sent: "पाठवले", hide: "लपवा", report: "या ऑफरची तक्रार करा",
      details: "माहिती मागवा", more: "अधिक जाणून घ्या", call: "कॉल करा", starts: "सुरुवात: {date}", renew: "नूतनीकरणाची विनंती करा", renewLine: "{issuer} यांना या प्रमाणपत्राचे नूतनीकरण करण्यास सांगा. दोन्ही परिस्थितींत ते पडताळता येईल.", introduction: "Qertiva वापरून अशी प्रमाणपत्रे द्या. दरवर्षी {count} मोफत, QR पडताळणीसह.", join: "मोफत खाते तयार करा", introductionPlain: "अशी प्रमाणपत्रे द्या. दरवर्षी {count} मोफत, QR पडताळणीसह.", failed: "पाठवता आले नाही. पुन्हा प्रयत्न करा.", wrong: "काय चूक आहे?", anything: "आणखी काही सांगायचे आहे का?", thanks: "धन्यवाद. आम्ही ते पाहू.",
      reasons: { false_promise: "यात खोटे आश्वासन आहे", not_a_course: "याचा या प्रमाणपत्राशी संबंध नाही", offensive: "हे आक्षेपार्ह आहे", pretends_to_be_someone: "हे दुसऱ्याच्या नावाचा वापर करते", other: "इतर काही" } },
  },
  ta: {
    pageTitle: "சான்றிதழைச் சரிபார்க்கவும்", codeLabel: "குறியீட்டு எண் அல்லது சரிபார்ப்புக் குறியீடு", verify: "சரிபார்க்கவும்", retry: "மீண்டும் முயலவும்",
    intro: "குறியீட்டு எண்ணை உள்ளிடவும், அல்லது சான்றிதழில் உள்ள QR குறியீட்டை ஸ்கேன் செய்யவும்.",
    linkedIn: "இது உங்கள் சான்றிதழா? LinkedIn-இல் சேர்க்கவும்", verifiedBy: "சரிபார்ப்பு:",
    problem: "இந்தச் சான்றிதழில் ஏதேனும் தவறு உள்ளதா? {issuer} மட்டுமே இதை மாற்ற முடியும். தயவுசெய்து அவர்களிடம் கேட்கவும்.",
    compare: "இங்குள்ள பெயர், வழங்கிய நிறுவனம், தேதிகள், குறியீட்டு எண் ஆகியவை உங்களிடம் உள்ள சான்றிதழுடன் பொருந்துகின்றனவா எனப் பார்க்கவும். ஏதேனும் வேறுபட்டால், வழங்கிய நிறுவனத்திடம் கேட்கவும்.",
    results: {
      active: { title: "பதிவு கிடைத்தது — விவரங்களை ஒப்பிடவும்", text: "இந்தக் குறியீடு வழங்கிய நிறுவனத்தின் பதிவுடன் பொருந்துகிறது." },
      revoked: { title: "சான்றிதழ் ரத்து செய்யப்பட்டது", text: "வழங்கிய நிறுவனம் இந்தச் சான்றிதழைத் திரும்பப் பெற்றுள்ளது." },
      ended: { title: "செல்லுபடிக்காலம் முடிந்தது", text: "இந்தச் சான்றிதழின் செல்லுபடிக்காலம் முடிந்துவிட்டது. இதன் பதிவு வழங்கிய நிறுவனத்திடம் உள்ளது." },
      reissued: { title: "சான்றிதழ் மீண்டும் வழங்கப்பட்டது", text: "இதற்குப் பதிலாகப் புதிய சான்றிதழ் வழங்கப்பட்டுள்ளது. தற்போதைய சான்றிதழுக்கு, வழங்கிய நிறுவனத்தைத் தொடர்புகொள்ளவும்." },
      notFound: { title: "இந்தச் சான்றிதழைச் சரிபார்க்க முடியவில்லை", text: "இந்தக் குறியீடு Qertiva பதிவு எதனுடனும் பொருந்தவில்லை. குறியீட்டைச் சரிபார்த்து மீண்டும் ஸ்கேன் செய்யவும், அல்லது வழங்கிய நிறுவனத்திடம் நேரடியாக உறுதிசெய்யவும்." },
      tooMany: { title: "பல குறியீடுகள் முயலப்பட்டன", text: "இந்த இணைப்பிலிருந்து உள்ளிட்ட பல குறியீடுகள் எந்தப் பதிவுடனும் பொருந்தவில்லை. பத்து நிமிடங்கள் காத்திருக்கவும், அல்லது சான்றிதழில் உள்ள QR குறியீட்டை ஸ்கேன் செய்யவும். அது இப்போதும் வேலை செய்யும்." },
      offline: { title: "இணைப்பில் சிக்கல்", text: "உங்கள் இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்." },
    },
    rows: { issuedTo: "பெறுபவர்", issuedBy: "வழங்கிய நிறுவனம்", issuedOn: "வழங்கிய தேதி", validUntil: "செல்லுபடியாகும் கடைசி தேதி", codeNumber: "குறியீட்டு எண்", status: "நிலை" },
    states: { active: "செல்லுபடியாகும்", revoked: "ரத்து" },
    offer: { from: "வழங்குபவர்: {issuer}", name: "உங்கள் பெயர்", mobile: "மொபைல் எண்", consent: "இது தொடர்பாக {issuer} என்னைத் தொடர்புகொள்ள ஒப்புக்கொள்கிறேன்", send: "அனுப்பவும்", sent: "அனுப்பப்பட்டது", hide: "மறைக்கவும்", report: "இந்தச் சலுகை குறித்துப் புகாரளிக்கவும்",
      details: "விவரங்களைக் கேட்கவும்", more: "மேலும் அறியவும்", call: "அழைக்கவும்", starts: "தொடக்கம்: {date}", renew: "புதுப்பிக்கக் கோரவும்", renewLine: "இந்தச் சான்றிதழைப் புதுப்பிக்குமாறு கேட்கவும்: {issuer}. புதுப்பித்தாலும் இல்லாவிட்டாலும் இதைச் சரிபார்க்க முடியும்.", introduction: "Qertiva மூலம் இது போன்ற சான்றிதழ்களை வழங்கவும். ஆண்டுதோறும் {count} இலவசம், QR சரிபார்ப்புடன்.", join: "இலவசக் கணக்கை உருவாக்கவும்", introductionPlain: "இது போன்ற சான்றிதழ்களை வழங்கவும். ஆண்டுதோறும் {count} இலவசம், QR சரிபார்ப்புடன்.", failed: "அனுப்ப முடியவில்லை. மீண்டும் முயலவும்.", wrong: "என்ன தவறு?", anything: "வேறு ஏதேனும் சொல்ல வேண்டுமா?", thanks: "நன்றி. நாங்கள் இதைப் பார்க்கிறோம்.",
      reasons: { false_promise: "பொய்யான வாக்குறுதி அளிக்கிறது", not_a_course: "இந்தச் சான்றிதழுடன் தொடர்பில்லாதது", offensive: "புண்படுத்தும் வகையில் உள்ளது", pretends_to_be_someone: "வேறொருவர் போல் நடிக்கிறது", other: "வேறு காரணம்" } },
  },
  te: {
    pageTitle: "సర్టిఫికెట్‌ను ధ్రువీకరించండి", codeLabel: "కోడ్ నంబర్ లేదా ధ్రువీకరణ కోడ్", verify: "ధ్రువీకరించండి", retry: "మళ్లీ ప్రయత్నించండి",
    intro: "కోడ్ నంబర్ ఇవ్వండి, లేదా సర్టిఫికెట్‌పై ఉన్న QR కోడ్‌ను స్కాన్ చేయండి.",
    linkedIn: "ఇది మీ సర్టిఫికెట్టేనా? LinkedIn లో చేర్చండి", verifiedBy: "ధ్రువీకరణ:",
    problem: "ఈ సర్టిఫికెట్‌లో ఏదైనా తప్పు ఉందా? {issuer} మాత్రమే దీన్ని మార్చగలదు, కాబట్టి దయచేసి వారిని అడగండి.",
    compare: "ఇక్కడ ఉన్న పేరు, జారీ చేసిన సంస్థ, తేదీలు, కోడ్ నంబర్ మీ వద్ద ఉన్న సర్టిఫికెట్‌తో సరిపోలుతున్నాయో లేదో చూడండి. ఏదైనా తేడా ఉంటే, జారీ చేసిన సంస్థను అడగండి.",
    results: {
      active: { title: "రికార్డు దొరికింది — వివరాలను పోల్చి చూడండి", text: "ఈ కోడ్ జారీ చేసిన సంస్థ రికార్డుతో సరిపోలింది." },
      revoked: { title: "సర్టిఫికెట్ రద్దు చేయబడింది", text: "జారీ చేసిన సంస్థ ఈ సర్టిఫికెట్‌ను ఉపసంహరించుకుంది." },
      ended: { title: "చెల్లుబాటు ముగిసింది", text: "ఈ సర్టిఫికెట్ చెల్లుబాటు ముగిసింది. దీని రికార్డు జారీ చేసిన సంస్థ వద్ద ఉంది." },
      reissued: { title: "సర్టిఫికెట్ మళ్లీ జారీ చేయబడింది", text: "దీని స్థానంలో కొత్త సర్టిఫికెట్ జారీ చేయబడింది. ప్రస్తుత సర్టిఫికెట్ కోసం జారీ చేసిన సంస్థను అడగండి." },
      notFound: { title: "ఈ సర్టిఫికెట్‌ను ధ్రువీకరించలేకపోయాము", text: "ఈ కోడ్ Qertiva లోని ఏ రికార్డుతోనూ సరిపోలలేదు. కోడ్‌ను సరిచూసి మళ్లీ స్కాన్ చేయండి, లేదా జారీ చేసిన సంస్థను నేరుగా సంప్రదించి నిర్ధారించుకోండి." },
      tooMany: { title: "చాలా కోడ్‌లు ప్రయత్నించారు", text: "ఈ కనెక్షన్ నుండి ఇచ్చిన చాలా కోడ్‌లు ఏ రికార్డుతోనూ సరిపోలలేదు. పది నిమిషాలు వేచి ఉండండి, లేదా సర్టిఫికెట్‌పై ఉన్న QR కోడ్‌ను స్కాన్ చేయండి. అది ఇప్పటికీ పనిచేస్తుంది." },
      offline: { title: "కనెక్షన్ సమస్య", text: "మీ ఇంటర్నెట్ కనెక్షన్‌ను సరిచూసి మళ్లీ ప్రయత్నించండి." },
    },
    rows: { issuedTo: "గ్రహీత", issuedBy: "జారీ చేసిన సంస్థ", issuedOn: "జారీ చేసిన తేదీ", validUntil: "చెల్లుబాటు చివరి తేదీ", codeNumber: "కోడ్ నంబర్", status: "స్థితి" },
    states: { active: "చెల్లుతుంది", revoked: "రద్దు" },
    offer: { from: "అందిస్తున్నవారు: {issuer}", name: "మీ పేరు", mobile: "మొబైల్ నంబర్", consent: "దీని గురించి {issuer} నన్ను సంప్రదించడానికి అంగీకరిస్తున్నాను", send: "పంపండి", sent: "పంపబడింది", hide: "దాచండి", report: "ఈ ఆఫర్‌పై ఫిర్యాదు చేయండి",
      details: "వివరాలు అడగండి", more: "మరింత తెలుసుకోండి", call: "కాల్ చేయండి", starts: "ప్రారంభం: {date}", renew: "పునరుద్ధరణ కోరండి", renewLine: "ఈ సర్టిఫికెట్‌ను పునరుద్ధరించమని అడగండి: {issuer}. పునరుద్ధరించినా, లేకపోయినా దీన్ని ధ్రువీకరించవచ్చు.", introduction: "Qertiva తో ఇలాంటి సర్టిఫికెట్లు జారీ చేయండి. ప్రతి సంవత్సరం {count} ఉచితం, QR ధ్రువీకరణతో సహా.", join: "ఉచిత ఖాతా తెరవండి", introductionPlain: "ఇలాంటి సర్టిఫికెట్లు జారీ చేయండి. ప్రతి సంవత్సరం {count} ఉచితం, QR ధ్రువీకరణతో సహా.", failed: "పంపలేకపోయాము. మళ్లీ ప్రయత్నించండి.", wrong: "తప్పు ఏమిటి?", anything: "ఇంకేమైనా చెప్పాలా?", thanks: "ధన్యవాదాలు. మేము దీన్ని పరిశీలిస్తాము.",
      reasons: { false_promise: "ఇది తప్పుడు వాగ్దానం చేస్తోంది", not_a_course: "దీనికి ఈ సర్టిఫికెట్‌తో సంబంధం లేదు", offensive: "ఇది అభ్యంతరకరంగా ఉంది", pretends_to_be_someone: "ఇది వేరొకరి పేరును వాడుతోంది", other: "వేరే కారణం" } },
  },
  kn: {
    pageTitle: "ಪ್ರಮಾಣಪತ್ರವನ್ನು ಪರಿಶೀಲಿಸಿ", codeLabel: "ಕೋಡ್ ಸಂಖ್ಯೆ ಅಥವಾ ಪರಿಶೀಲನಾ ಕೋಡ್", verify: "ಪರಿಶೀಲಿಸಿ", retry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
    intro: "ಕೋಡ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ, ಅಥವಾ ಪ್ರಮಾಣಪತ್ರದ ಮೇಲಿನ QR ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.",
    linkedIn: "ಇದು ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವೇ? ಇದನ್ನು LinkedIn ಗೆ ಸೇರಿಸಿ", verifiedBy: "ಪರಿಶೀಲನೆ:",
    problem: "ಈ ಪ್ರಮಾಣಪತ್ರದಲ್ಲಿ ಏನಾದರೂ ತಪ್ಪಿದೆಯೇ? {issuer} ಮಾತ್ರ ಇದನ್ನು ಬದಲಾಯಿಸಬಹುದು, ಆದ್ದರಿಂದ ದಯವಿಟ್ಟು ಅವರನ್ನು ಕೇಳಿ.",
    compare: "ಇಲ್ಲಿರುವ ಹೆಸರು, ನೀಡಿದ ಸಂಸ್ಥೆ, ದಿನಾಂಕಗಳು ಮತ್ತು ಕೋಡ್ ಸಂಖ್ಯೆ ನಿಮ್ಮ ಬಳಿ ಇರುವ ಪ್ರಮಾಣಪತ್ರಕ್ಕೆ ಹೊಂದಿಕೆಯಾಗುತ್ತವೆಯೇ ಎಂದು ನೋಡಿ. ಏನಾದರೂ ಬೇರೆಯಾಗಿದ್ದರೆ, ನೀಡಿದ ಸಂಸ್ಥೆಯನ್ನು ಕೇಳಿ.",
    results: {
      active: { title: "ದಾಖಲೆ ಸಿಕ್ಕಿದೆ — ವಿವರಗಳನ್ನು ಹೋಲಿಸಿ ನೋಡಿ", text: "ಈ ಕೋಡ್ ನೀಡಿದ ಸಂಸ್ಥೆಯ ದಾಖಲೆಗೆ ಹೊಂದಿಕೆಯಾಗುತ್ತದೆ." },
      revoked: { title: "ಪ್ರಮಾಣಪತ್ರವನ್ನು ರದ್ದುಪಡಿಸಲಾಗಿದೆ", text: "ನೀಡಿದ ಸಂಸ್ಥೆಯು ಈ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಹಿಂಪಡೆದಿದೆ." },
      ended: { title: "ಮಾನ್ಯತೆ ಮುಗಿದಿದೆ", text: "ಈ ಪ್ರಮಾಣಪತ್ರದ ಮಾನ್ಯತೆ ಮುಗಿದಿದೆ. ಇದರ ದಾಖಲೆ ನೀಡಿದ ಸಂಸ್ಥೆಯ ಬಳಿ ಇದೆ." },
      reissued: { title: "ಪ್ರಮಾಣಪತ್ರವನ್ನು ಮರುನೀಡಲಾಗಿದೆ", text: "ಇದರ ಬದಲಿಗೆ ಹೊಸ ಪ್ರಮಾಣಪತ್ರ ನೀಡಲಾಗಿದೆ. ಪ್ರಸ್ತುತ ಪ್ರಮಾಣಪತ್ರಕ್ಕಾಗಿ ನೀಡಿದ ಸಂಸ್ಥೆಯನ್ನು ಕೇಳಿ." },
      notFound: { title: "ಈ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ", text: "ಈ ಕೋಡ್ Qertiva ದ ಯಾವುದೇ ದಾಖಲೆಗೆ ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ. ಕೋಡ್ ಸರಿಯಾಗಿದೆಯೇ ನೋಡಿ ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ, ಅಥವಾ ನೀಡಿದ ಸಂಸ್ಥೆಯನ್ನು ನೇರವಾಗಿ ಕೇಳಿ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ." },
      tooMany: { title: "ಹಲವು ಕೋಡ್‌ಗಳನ್ನು ಪ್ರಯತ್ನಿಸಲಾಗಿದೆ", text: "ಈ ಸಂಪರ್ಕದಿಂದ ನೀಡಿದ ಹಲವು ಕೋಡ್‌ಗಳು ಯಾವುದೇ ದಾಖಲೆಗೆ ಹೊಂದಿಕೆಯಾಗಲಿಲ್ಲ. ಹತ್ತು ನಿಮಿಷ ಕಾಯಿರಿ, ಅಥವಾ ಪ್ರಮಾಣಪತ್ರದ ಮೇಲಿನ QR ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ. ಅದು ಈಗಲೂ ಕೆಲಸ ಮಾಡುತ್ತದೆ." },
      offline: { title: "ಸಂಪರ್ಕದ ಸಮಸ್ಯೆ", text: "ನಿಮ್ಮ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ." },
    },
    rows: { issuedTo: "ಪಡೆದವರು", issuedBy: "ನೀಡಿದ ಸಂಸ್ಥೆ", issuedOn: "ನೀಡಿದ ದಿನಾಂಕ", validUntil: "ಮಾನ್ಯತೆಯ ಕೊನೆಯ ದಿನಾಂಕ", codeNumber: "ಕೋಡ್ ಸಂಖ್ಯೆ", status: "ಸ್ಥಿತಿ" },
    states: { active: "ಮಾನ್ಯ", revoked: "ರದ್ದು" },
    offer: { from: "ನೀಡುತ್ತಿರುವವರು: {issuer}", name: "ನಿಮ್ಮ ಹೆಸರು", mobile: "ಮೊಬೈಲ್ ಸಂಖ್ಯೆ", consent: "ಈ ಬಗ್ಗೆ {issuer} ನನ್ನನ್ನು ಸಂಪರ್ಕಿಸಲು ಒಪ್ಪುತ್ತೇನೆ", send: "ಕಳುಹಿಸಿ", sent: "ಕಳುಹಿಸಲಾಗಿದೆ", hide: "ಮರೆಮಾಡಿ", report: "ಈ ಆಫರ್ ಬಗ್ಗೆ ದೂರು ನೀಡಿ",
      details: "ವಿವರಗಳನ್ನು ಕೇಳಿ", more: "ಇನ್ನಷ್ಟು ತಿಳಿಯಿರಿ", call: "ಕರೆ ಮಾಡಿ", starts: "ಪ್ರಾರಂಭ: {date}", renew: "ನವೀಕರಣಕ್ಕೆ ವಿನಂತಿಸಿ", renewLine: "ಈ ಪ್ರಮಾಣಪತ್ರವನ್ನು ನವೀಕರಿಸಲು ಕೇಳಿ: {issuer}. ನವೀಕರಿಸಿದರೂ, ಇಲ್ಲದಿದ್ದರೂ ಇದನ್ನು ಪರಿಶೀಲಿಸಬಹುದು.", introduction: "Qertiva ಮೂಲಕ ಇಂತಹ ಪ್ರಮಾಣಪತ್ರಗಳನ್ನು ನೀಡಿ. ಪ್ರತಿ ವರ್ಷ {count} ಉಚಿತ, QR ಪರಿಶೀಲನೆ ಸೇರಿದೆ.", join: "ಉಚಿತ ಖಾತೆ ತೆರೆಯಿರಿ", introductionPlain: "ಇಂತಹ ಪ್ರಮಾಣಪತ್ರಗಳನ್ನು ನೀಡಿ. ಪ್ರತಿ ವರ್ಷ {count} ಉಚಿತ, QR ಪರಿಶೀಲನೆ ಸೇರಿದೆ.", failed: "ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", wrong: "ಏನು ತಪ್ಪಾಗಿದೆ?", anything: "ಬೇರೇನಾದರೂ ಹೇಳಬೇಕೆ?", thanks: "ಧನ್ಯವಾದಗಳು. ನಾವು ಇದನ್ನು ನೋಡುತ್ತೇವೆ.",
      reasons: { false_promise: "ಇದು ಸುಳ್ಳು ಭರವಸೆ ನೀಡುತ್ತದೆ", not_a_course: "ಇದಕ್ಕೂ ಈ ಪ್ರಮಾಣಪತ್ರಕ್ಕೂ ಸಂಬಂಧವಿಲ್ಲ", offensive: "ಇದು ಆಕ್ಷೇಪಾರ್ಹವಾಗಿದೆ", pretends_to_be_someone: "ಇದು ಬೇರೆಯವರ ಹೆಸರನ್ನು ಬಳಸುತ್ತಿದೆ", other: "ಬೇರೆ ಕಾರಣ" } },
  },
  ml: {
    pageTitle: "സർട്ടിഫിക്കറ്റ് പരിശോധിക്കുക", codeLabel: "കോഡ് നമ്പർ അല്ലെങ്കിൽ പരിശോധനാ കോഡ്", verify: "പരിശോധിക്കുക", retry: "വീണ്ടും ശ്രമിക്കുക",
    intro: "കോഡ് നമ്പർ നൽകുക, അല്ലെങ്കിൽ സർട്ടിഫിക്കറ്റിലെ QR കോഡ് സ്കാൻ ചെയ്യുക.",
    linkedIn: "ഇത് നിങ്ങളുടെ സർട്ടിഫിക്കറ്റാണോ? LinkedIn-ൽ ചേർക്കുക", verifiedBy: "പരിശോധന:",
    problem: "ഈ സർട്ടിഫിക്കറ്റിൽ എന്തെങ്കിലും തെറ്റുണ്ടോ? {issuer} മാത്രമേ ഇത് മാറ്റാൻ കഴിയൂ, അതിനാൽ ദയവായി അവരോട് ചോദിക്കുക.",
    compare: "ഇവിടെയുള്ള പേര്, നൽകിയ സ്ഥാപനം, തീയതികൾ, കോഡ് നമ്പർ എന്നിവ നിങ്ങളുടെ കൈവശമുള്ള സർട്ടിഫിക്കറ്റുമായി യോജിക്കുന്നുണ്ടോ എന്ന് നോക്കുക. എന്തെങ്കിലും വ്യത്യാസമുണ്ടെങ്കിൽ, നൽകിയ സ്ഥാപനത്തോട് ചോദിക്കുക.",
    results: {
      active: { title: "രേഖ കണ്ടെത്തി — വിവരങ്ങൾ ഒത്തുനോക്കുക", text: "ഈ കോഡ് നൽകിയ സ്ഥാപനത്തിന്റെ രേഖയുമായി യോജിക്കുന്നു." },
      revoked: { title: "സർട്ടിഫിക്കറ്റ് റദ്ദാക്കി", text: "നൽകിയ സ്ഥാപനം ഈ സർട്ടിഫിക്കറ്റ് പിൻവലിച്ചിരിക്കുന്നു." },
      ended: { title: "കാലാവധി കഴിഞ്ഞു", text: "ഈ സർട്ടിഫിക്കറ്റിന്റെ കാലാവധി കഴിഞ്ഞു. ഇതിന്റെ രേഖ നൽകിയ സ്ഥാപനത്തിന്റെ പക്കലുണ്ട്." },
      reissued: { title: "സർട്ടിഫിക്കറ്റ് വീണ്ടും നൽകി", text: "ഇതിനു പകരം പുതിയ സർട്ടിഫിക്കറ്റ് നൽകിയിട്ടുണ്ട്. നിലവിലുള്ള സർട്ടിഫിക്കറ്റിനായി നൽകിയ സ്ഥാപനത്തോട് ചോദിക്കുക." },
      notFound: { title: "ഈ സർട്ടിഫിക്കറ്റ് സ്ഥിരീകരിക്കാനായില്ല", text: "ഈ കോഡ് Qertiva-യിലെ ഒരു രേഖയുമായും യോജിക്കുന്നില്ല. കോഡ് പരിശോധിച്ച് വീണ്ടും സ്കാൻ ചെയ്യുക, അല്ലെങ്കിൽ നൽകിയ സ്ഥാപനത്തോട് നേരിട്ട് ചോദിച്ച് ഉറപ്പാക്കുക." },
      tooMany: { title: "വളരെയധികം കോഡുകൾ പരീക്ഷിച്ചു", text: "ഈ കണക്ഷനിൽ നിന്ന് നൽകിയ പല കോഡുകളും ഒരു രേഖയുമായും യോജിച്ചില്ല. പത്ത് മിനിറ്റ് കാത്തിരിക്കുക, അല്ലെങ്കിൽ സർട്ടിഫിക്കറ്റിലെ QR കോഡ് സ്കാൻ ചെയ്യുക. അത് ഇപ്പോഴും പ്രവർത്തിക്കും." },
      offline: { title: "കണക്ഷൻ പ്രശ്നം", text: "നിങ്ങളുടെ ഇന്റർനെറ്റ് കണക്ഷൻ പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കുക." },
    },
    rows: { issuedTo: "ലഭിച്ചയാൾ", issuedBy: "നൽകിയ സ്ഥാപനം", issuedOn: "നൽകിയ തീയതി", validUntil: "കാലാവധി തീരുന്ന തീയതി", codeNumber: "കോഡ് നമ്പർ", status: "നില" },
    states: { active: "സാധുവാണ്", revoked: "റദ്ദാക്കി" },
    offer: { from: "നൽകുന്നത്: {issuer}", name: "നിങ്ങളുടെ പേര്", mobile: "മൊബൈൽ നമ്പർ", consent: "ഇതിനെക്കുറിച്ച് {issuer} എന്നെ ബന്ധപ്പെടുന്നതിന് ഞാൻ സമ്മതിക്കുന്നു", send: "അയയ്ക്കുക", sent: "അയച്ചു", hide: "മറയ്ക്കുക", report: "ഈ ഓഫറിനെക്കുറിച്ച് പരാതിപ്പെടുക",
      details: "വിവരങ്ങൾ ചോദിക്കുക", more: "കൂടുതൽ അറിയുക", call: "വിളിക്കുക", starts: "ആരംഭം: {date}", renew: "പുതുക്കാൻ അഭ്യർത്ഥിക്കുക", renewLine: "ഈ സർട്ടിഫിക്കറ്റ് പുതുക്കാൻ ആവശ്യപ്പെടുക: {issuer}. പുതുക്കിയാലും ഇല്ലെങ്കിലും ഇത് പരിശോധിക്കാനാകും.", introduction: "Qertiva ഉപയോഗിച്ച് ഇതുപോലുള്ള സർട്ടിഫിക്കറ്റുകൾ നൽകുക. എല്ലാ വർഷവും {count} സൗജന്യം, QR പരിശോധന ഉൾപ്പെടെ.", join: "സൗജന്യ അക്കൗണ്ട് തുറക്കുക", introductionPlain: "ഇതുപോലുള്ള സർട്ടിഫിക്കറ്റുകൾ നൽകുക. എല്ലാ വർഷവും {count} സൗജന്യം, QR പരിശോധന ഉൾപ്പെടെ.", failed: "അയയ്ക്കാനായില്ല. വീണ്ടും ശ്രമിക്കുക.", wrong: "എന്താണ് തെറ്റ്?", anything: "മറ്റെന്തെങ്കിലും പറയാനുണ്ടോ?", thanks: "നന്ദി. ഞങ്ങൾ ഇത് പരിശോധിക്കാം.",
      reasons: { false_promise: "ഇത് തെറ്റായ വാഗ്ദാനം നൽകുന്നു", not_a_course: "ഇതിന് ഈ സർട്ടിഫിക്കറ്റുമായി ബന്ധമില്ല", offensive: "ഇത് ആക്ഷേപകരമാണ്", pretends_to_be_someone: "ഇത് മറ്റൊരാളായി നടിക്കുന്നു", other: "മറ്റൊരു കാരണം" } },
  },
  bn: {
    pageTitle: "সার্টিফিকেট যাচাই করুন", codeLabel: "কোড নম্বর বা যাচাইকরণ কোড", verify: "যাচাই করুন", retry: "আবার চেষ্টা করুন",
    intro: "কোড নম্বর লিখুন, অথবা সার্টিফিকেটের QR কোড স্ক্যান করুন।",
    linkedIn: "এটি কি আপনার সার্টিফিকেট? LinkedIn-এ যোগ করুন", verifiedBy: "যাচাইকরণ:",
    problem: "এই সার্টিফিকেটে কি কোনো ভুল আছে? শুধু {issuer} এটি বদলাতে পারে, তাই অনুগ্রহ করে তাদের জিজ্ঞাসা করুন।",
    compare: "এখানে দেওয়া নাম, প্রদানকারী প্রতিষ্ঠান, তারিখ ও কোড নম্বর আপনার কাছে থাকা সার্টিফিকেটের সঙ্গে মেলে কি না দেখুন। কিছু আলাদা হলে প্রদানকারী প্রতিষ্ঠানকে জিজ্ঞাসা করুন।",
    results: {
      active: { title: "রেকর্ড পাওয়া গেছে — বিবরণ মিলিয়ে দেখুন", text: "এই কোড প্রদানকারী প্রতিষ্ঠানের রেকর্ডের সঙ্গে মেলে।" },
      revoked: { title: "সার্টিফিকেট বাতিল করা হয়েছে", text: "প্রদানকারী প্রতিষ্ঠান এই সার্টিফিকেট ফিরিয়ে নিয়েছে।" },
      ended: { title: "মেয়াদ শেষ", text: "এই সার্টিফিকেটের মেয়াদ শেষ হয়েছে। এর রেকর্ড প্রদানকারী প্রতিষ্ঠানের কাছে আছে।" },
      reissued: { title: "সার্টিফিকেট আবার দেওয়া হয়েছে", text: "এর বদলে নতুন সার্টিফিকেট দেওয়া হয়েছে। বর্তমান সার্টিফিকেটের জন্য প্রদানকারী প্রতিষ্ঠানকে জিজ্ঞাসা করুন।" },
      notFound: { title: "আমরা এই সার্টিফিকেট যাচাই করতে পারিনি", text: "এই কোড Qertiva-র কোনো রেকর্ডের সঙ্গে মেলে না। কোডটি দেখে নিয়ে আবার স্ক্যান করুন, অথবা সরাসরি প্রদানকারী প্রতিষ্ঠানের কাছে নিশ্চিত হয়ে নিন।" },
      tooMany: { title: "অনেকগুলি কোড চেষ্টা করা হয়েছে", text: "এই সংযোগ থেকে দেওয়া অনেক কোড কোনো রেকর্ডের সঙ্গে মেলেনি। দশ মিনিট অপেক্ষা করুন, অথবা সার্টিফিকেটের QR কোড স্ক্যান করুন। সেটি এখনও কাজ করে।" },
      offline: { title: "সংযোগের সমস্যা", text: "আপনার ইন্টারনেট সংযোগ দেখে নিয়ে আবার চেষ্টা করুন।" },
    },
    rows: { issuedTo: "প্রাপক", issuedBy: "প্রদানকারী প্রতিষ্ঠান", issuedOn: "প্রদানের তারিখ", validUntil: "মেয়াদের শেষ তারিখ", codeNumber: "কোড নম্বর", status: "অবস্থা" },
    states: { active: "বৈধ", revoked: "বাতিল" },
    offer: { from: "{issuer}-এর পক্ষ থেকে", name: "আপনার নাম", mobile: "মোবাইল নম্বর", consent: "এই বিষয়ে {issuer} আমার সঙ্গে যোগাযোগ করতে পারে, এতে আমি সম্মত", send: "পাঠান", sent: "পাঠানো হয়েছে", hide: "লুকান", report: "এই অফার নিয়ে অভিযোগ করুন",
      details: "বিস্তারিত জানতে চান", more: "আরও জানুন", call: "কল করুন", starts: "শুরু: {date}", renew: "নবীকরণের অনুরোধ করুন", renewLine: "{issuer}-কে এই সার্টিফিকেট নবীকরণ করতে বলুন। নবীকরণ হোক বা না হোক, এটি যাচাই করা যাবে।", introduction: "Qertiva দিয়ে এমন সার্টিফিকেট দিন। প্রতি বছর {count}টি বিনামূল্যে, QR যাচাইকরণ সহ।", join: "বিনামূল্যে অ্যাকাউন্ট খুলুন", introductionPlain: "এমন সার্টিফিকেট দিন। প্রতি বছর {count}টি বিনামূল্যে, QR যাচাইকরণ সহ।", failed: "পাঠানো যায়নি। আবার চেষ্টা করুন।", wrong: "কী ভুল আছে?", anything: "আর কিছু বলতে চান?", thanks: "ধন্যবাদ। আমরা এটি দেখব।",
      reasons: { false_promise: "এটি মিথ্যা প্রতিশ্রুতি দেয়", not_a_course: "এই সার্টিফিকেটের সঙ্গে এর কোনো সম্পর্ক নেই", offensive: "এটি আপত্তিকর", pretends_to_be_someone: "এটি অন্য কারও নাম ব্যবহার করছে", other: "অন্য কারণ" } },
  },
  bho: {
    pageTitle: "प्रमाणपत्र के जाँच करीं", codeLabel: "कोड नंबर भा जाँच कोड", verify: "जाँच करीं", retry: "फेर से कोसिस करीं",
    intro: "कोड नंबर डालीं, भा प्रमाणपत्र पर छपल QR कोड स्कैन करीं।",
    linkedIn: "का ई रउरे प्रमाणपत्र ह? एकरा के LinkedIn पर जोड़ीं", verifiedBy: "जाँच:",
    problem: "का एह प्रमाणपत्र में कुछ गलत बा? एकरा के खाली {issuer} बदल सकेला, एहसे उनहीं से पूछीं।",
    compare: "देखीं कि इहाँ दिहल नाम, जारी करे वाला संस्था, तारीख आ कोड नंबर रउरा लगे मौजूद प्रमाणपत्र से मिलत बा कि ना। कुछुओ अलग होखे, त जारी करे वाला संस्था से पूछीं।",
    results: {
      active: { title: "रिकॉर्ड मिलल — बिबरन मिला के देखीं", text: "ई कोड जारी करे वाला संस्था के रिकॉर्ड से मिलत बा।" },
      revoked: { title: "प्रमाणपत्र रद्द कर दिहल गइल बा", text: "जारी करे वाला संस्था ई प्रमाणपत्र वापस ले लेले बा।" },
      ended: { title: "बैधता खतम", text: "एह प्रमाणपत्र के बैधता खतम हो गइल बा। एकर रिकॉर्ड जारी करे वाला संस्था के लगे बा।" },
      reissued: { title: "प्रमाणपत्र दोबारा जारी भइल बा", text: "एकरा जगह नया प्रमाणपत्र जारी भइल बा। नया प्रमाणपत्र खातिर जारी करे वाला संस्था से पूछीं।" },
      notFound: { title: "हमनी के एह प्रमाणपत्र के जाँच ना कर पवनी जा", text: "ई कोड Qertiva के कवनो रिकॉर्ड से नइखे मिलत। कोड देख के फेर से स्कैन करीं, भा सीधे जारी करे वाला संस्था से पक्का करीं।" },
      tooMany: { title: "बहुते कोड आजमावल गइल", text: "एह कनेक्शन से डालल कई गो कोड कवनो रिकॉर्ड से ना मिलल। दस मिनट रुकीं, भा प्रमाणपत्र के QR कोड स्कैन करीं। ऊ अबहियों काम करेला।" },
      offline: { title: "कनेक्शन के दिक्कत", text: "आपन इंटरनेट कनेक्शन देखीं आ फेर से कोसिस करीं।" },
    },
    rows: { issuedTo: "केकरा के जारी भइल", issuedBy: "जारी करे वाला संस्था", issuedOn: "जारी करे के तारीख", validUntil: "बैधता के आखिरी तारीख", codeNumber: "कोड नंबर", status: "स्थिति" },
    states: { active: "मान्य", revoked: "रद्द" },
    offer: { from: "{issuer} के ओर से", name: "रउरा नाम", mobile: "मोबाइल नंबर", consent: "हम सहमत बानी कि {issuer} एह बारे में हमरा से संपर्क कर सकेला", send: "भेजीं", sent: "भेज दिहल गइल", hide: "छिपाईं", report: "एह ऑफर के सिकाइत करीं",
      details: "जानकारी माँगीं", more: "अउरी जानीं", call: "कॉल करीं", starts: "सुरुआत: {date}", renew: "नवीनीकरण के निहोरा करीं", renewLine: "{issuer} से एह प्रमाणपत्र के नवीनीकरण करे के कहीं। नवीनीकरण होखे भा ना, एकर जाँच हो सकी।", introduction: "Qertiva से अइसन प्रमाणपत्र जारी करीं। हर साल {count} गो मुफ्त, QR जाँच के साथे।", join: "मुफ्त खाता बनाईं", introductionPlain: "अइसन प्रमाणपत्र जारी करीं। हर साल {count} गो मुफ्त, QR जाँच के साथे।", failed: "ना भेजा पाइल। फेर से कोसिस करीं।", wrong: "का गलत बा?", anything: "अउरी कुछ कहे के बा?", thanks: "धन्यवाद। हमनी के एकरा के देखब जा।",
      reasons: { false_promise: "ई झूठ वादा करत बा", not_a_course: "एकर एह प्रमाणपत्र से कवनो नाता नइखे", offensive: "ई आपत्तिजनक बा", pretends_to_be_someone: "ई केहू अउर के नाम इस्तेमाल करत बा", other: "कुछ अउर" } },
  },
};

/** The verification page's words. English for a language Qertiva does not have. Offer only signed-off languages. */
export function verifyText(lang: string): VerifyText {
  const text = written[lang as LanguageCode] ?? written.en;
  return { ...text, results: { ...text.results, expired: text.results.ended } };
}

/** A date as the visitor's language writes it, in India's time zone and with ordinary digits. */
export const languageDate = (value: string, lang: LanguageCode) => new Date(value)
  .toLocaleDateString(dateLocale(lang), { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Kolkata" });
