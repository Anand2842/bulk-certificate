import type { LanguageCode } from "./languages.ts";

type Email = { subject: string; heading: string; body: string; button: string };
export type DeliveryText = {
  hello: string; code: string; private: string; ignore: string; note: string; sentBy: string; sentFor: string; stop: string;
  certificate: Email; corrected: Email; reminder: Email; expiry: Email; share: Email; declined: Email;
  /** For a Meta template: {{1}} is the name, {{2}} the issuer, {{3}} the code. Meta approves each language separately. */
  whatsapp: string;
};

/** Gaps: {name}, {issuer}, {code}, {date} for expiry and {note} for a declined request. Issuer names are kept free of case endings. */
const written: Record<LanguageCode, DeliveryText> = {
  en: {
    hello: "Hello {name},", code: "Certificate code {code}. Anyone can use it to verify the certificate.",
    private: "This link is private to you. To let someone check the certificate, share its verification page.",
    ignore: "If this was not meant for you, ignore this email.",
    note: "They wrote: {note}", sentBy: "Sent by Qertiva for {issuer}.", sentFor: "Sent for {issuer}.", stop: "Stop emails from {issuer}",
    certificate: { subject: "Your certificate from {issuer}", heading: "Your certificate is ready", body: "{issuer} has issued you a certificate. Open it to download the PDF or share it.", button: "Open certificate" },
    corrected: { subject: "Your corrected certificate from {issuer}", heading: "Your certificate has been corrected", body: "{issuer} has corrected your certificate. The code and QR code are the same. Open it to download the new PDF.", button: "Open certificate" },
    reminder: { subject: "Your certificate from {issuer} is waiting", heading: "You have not opened your certificate yet", body: "{issuer} has issued you a certificate. Open it to download the PDF.", button: "Open certificate" },
    expiry: { subject: "Your certificate from {issuer} is valid until {date}", heading: "Your certificate’s validity ends soon", body: "Your certificate from {issuer} is valid until {date}. Its record can still be verified after that date.", button: "View certificate" },
    share: { subject: "Share your certificate from {issuer}", heading: "Share your certificate", body: "You have downloaded your certificate from {issuer}. You can also add it to LinkedIn or send it on WhatsApp.", button: "Share certificate" },
    declined: { subject: "{issuer} has answered your request", heading: "Your certificate was not changed", body: "{issuer} has looked at your request to correct your certificate and has not changed it.", button: "Open certificate" },
    whatsapp: "Hello {{1}}, {{2}} has issued you a certificate. Its code is {{3}}. Open it to download or share it. Reply STOP to get no more messages.",
  },
  hi: {
    hello: "नमस्ते {name},", code: "प्रमाणपत्र कोड: {code}। इससे कोई भी प्रमाणपत्र सत्यापित कर सकता है।",
    private: "यह लिंक केवल आपके लिए है। किसी और को प्रमाणपत्र जाँचने देने के लिए उसका सत्यापन पेज साझा करें।",
    ignore: "यदि यह ईमेल आपके लिए नहीं है, तो इसे अनदेखा करें।",
    note: "उनका संदेश: {note}", sentBy: "{issuer} की ओर से Qertiva ने भेजा।", sentFor: "{issuer} की ओर से भेजा गया।", stop: "{issuer} के ईमेल बंद करें",
    certificate: { subject: "{issuer} से आपका प्रमाणपत्र", heading: "आपका प्रमाणपत्र तैयार है", body: "{issuer} ने आपको प्रमाणपत्र जारी किया है। PDF डाउनलोड करने या साझा करने के लिए इसे खोलें।", button: "प्रमाणपत्र खोलें" },
    corrected: { subject: "{issuer} से आपका सुधारा गया प्रमाणपत्र", heading: "आपका प्रमाणपत्र सुधार दिया गया है", body: "{issuer} ने आपका प्रमाणपत्र सुधार दिया है। कोड और QR कोड वही हैं। नई PDF डाउनलोड करने के लिए इसे खोलें।", button: "प्रमाणपत्र खोलें" },
    reminder: { subject: "{issuer} से आपका प्रमाणपत्र आपकी प्रतीक्षा में है", heading: "आपने अभी तक अपना प्रमाणपत्र नहीं खोला है", body: "{issuer} ने आपको प्रमाणपत्र जारी किया है। PDF डाउनलोड करने के लिए इसे खोलें।", button: "प्रमाणपत्र खोलें" },
    expiry: { subject: "{issuer} से आपका प्रमाणपत्र {date} तक वैध है", heading: "आपके प्रमाणपत्र की वैधता जल्द समाप्त होगी", body: "{issuer} से मिला आपका प्रमाणपत्र {date} तक वैध है। उसके बाद भी इसका रिकॉर्ड सत्यापित किया जा सकेगा।", button: "प्रमाणपत्र देखें" },
    share: { subject: "{issuer} से मिला अपना प्रमाणपत्र साझा करें", heading: "अपना प्रमाणपत्र साझा करें", body: "आपने {issuer} से मिला अपना प्रमाणपत्र डाउनलोड कर लिया है। आप इसे LinkedIn पर जोड़ सकते हैं या WhatsApp पर भेज सकते हैं।", button: "प्रमाणपत्र साझा करें" },
    declined: { subject: "{issuer} ने आपके अनुरोध का जवाब दिया है", heading: "आपका प्रमाणपत्र नहीं बदला गया", body: "{issuer} ने प्रमाणपत्र सुधारने का आपका अनुरोध देखा और उसे नहीं बदला।", button: "प्रमाणपत्र खोलें" },
    whatsapp: "नमस्ते {{1}}, {{2}} ने आपको प्रमाणपत्र जारी किया है। इसका कोड {{3}} है। इसे डाउनलोड या साझा करने के लिए खोलें। आगे संदेश न पाने के लिए STOP लिखकर भेजें।",
  },
  mr: {
    hello: "नमस्कार {name},", code: "प्रमाणपत्र कोड: {code}. याने कोणीही प्रमाणपत्र पडताळू शकते.",
    private: "ही लिंक फक्त तुमच्यासाठी आहे. इतरांना प्रमाणपत्र तपासू देण्यासाठी त्याचे पडताळणी पान शेअर करा.",
    ignore: "हा ईमेल तुमच्यासाठी नसेल तर त्याकडे दुर्लक्ष करा.",
    note: "त्यांचा संदेश: {note}", sentBy: "{issuer} यांच्या वतीने Qertiva ने पाठवले.", sentFor: "{issuer} यांच्या वतीने पाठवले.", stop: "{issuer} यांचे ईमेल बंद करा",
    certificate: { subject: "{issuer} यांच्याकडून तुमचे प्रमाणपत्र", heading: "तुमचे प्रमाणपत्र तयार आहे", body: "{issuer} यांनी तुम्हाला प्रमाणपत्र दिले आहे. PDF डाउनलोड करण्यासाठी किंवा शेअर करण्यासाठी ते उघडा.", button: "प्रमाणपत्र उघडा" },
    corrected: { subject: "{issuer} यांच्याकडून तुमचे दुरुस्त केलेले प्रमाणपत्र", heading: "तुमचे प्रमाणपत्र दुरुस्त केले आहे", body: "{issuer} यांनी तुमचे प्रमाणपत्र दुरुस्त केले आहे. कोड आणि QR कोड तेच आहेत. नवीन PDF डाउनलोड करण्यासाठी ते उघडा.", button: "प्रमाणपत्र उघडा" },
    reminder: { subject: "{issuer} यांच्याकडील तुमचे प्रमाणपत्र अजून उघडलेले नाही", heading: "तुम्ही अजून तुमचे प्रमाणपत्र उघडलेले नाही", body: "{issuer} यांनी तुम्हाला प्रमाणपत्र दिले आहे. PDF डाउनलोड करण्यासाठी ते उघडा.", button: "प्रमाणपत्र उघडा" },
    expiry: { subject: "{issuer} यांच्याकडील तुमचे प्रमाणपत्र {date} पर्यंत वैध आहे", heading: "तुमच्या प्रमाणपत्राची वैधता लवकरच संपेल", body: "{issuer} यांच्याकडील तुमचे प्रमाणपत्र {date} पर्यंत वैध आहे. त्यानंतरही त्याची नोंद पडताळता येईल.", button: "प्रमाणपत्र पाहा" },
    share: { subject: "{issuer} यांच्याकडून मिळालेले तुमचे प्रमाणपत्र शेअर करा", heading: "तुमचे प्रमाणपत्र शेअर करा", body: "तुम्ही {issuer} यांच्याकडून मिळालेले प्रमाणपत्र डाउनलोड केले आहे. तुम्ही ते LinkedIn वर जोडू शकता किंवा WhatsApp वर पाठवू शकता.", button: "प्रमाणपत्र शेअर करा" },
    declined: { subject: "{issuer} यांनी तुमच्या विनंतीला उत्तर दिले आहे", heading: "तुमचे प्रमाणपत्र बदललेले नाही", body: "{issuer} यांनी प्रमाणपत्र दुरुस्त करण्याची तुमची विनंती पाहिली आणि ते बदललेले नाही.", button: "प्रमाणपत्र उघडा" },
    whatsapp: "नमस्कार {{1}}, {{2}} यांनी तुम्हाला प्रमाणपत्र दिले आहे. त्याचा कोड {{3}} आहे. ते डाउनलोड किंवा शेअर करण्यासाठी उघडा. पुढे संदेश नको असतील तर STOP असे उत्तर पाठवा.",
  },
  ta: {
    hello: "வணக்கம் {name},", code: "சான்றிதழ் குறியீடு: {code}. இதைக் கொண்டு யார் வேண்டுமானாலும் சான்றிதழைச் சரிபார்க்கலாம்.",
    private: "இந்த இணைப்பு உங்களுக்கு மட்டுமே உரியது. மற்றவர்கள் சான்றிதழைச் சரிபார்க்க, அதன் சரிபார்ப்புப் பக்கத்தைப் பகிரவும்.",
    ignore: "இந்த மின்னஞ்சல் உங்களுக்கானது இல்லையெனில், புறக்கணிக்கவும்.",
    note: "அவர்களின் செய்தி: {note}", sentBy: "அனுப்பியது Qertiva, வழங்கிய நிறுவனம்: {issuer}.", sentFor: "வழங்கிய நிறுவனம்: {issuer}.", stop: "இந்த மின்னஞ்சல்களை நிறுத்தவும்: {issuer}",
    certificate: { subject: "உங்கள் சான்றிதழ் – {issuer}", heading: "உங்கள் சான்றிதழ் தயாராக உள்ளது", body: "{issuer} உங்களுக்குச் சான்றிதழ் வழங்கியுள்ளது. PDF-ஐப் பதிவிறக்க அல்லது பகிர, அதைத் திறக்கவும்.", button: "சான்றிதழைத் திறக்கவும்" },
    corrected: { subject: "திருத்தப்பட்ட உங்கள் சான்றிதழ் – {issuer}", heading: "உங்கள் சான்றிதழ் திருத்தப்பட்டுள்ளது", body: "{issuer} உங்கள் சான்றிதழைத் திருத்தியுள்ளது. குறியீடும் QR குறியீடும் மாறவில்லை. புதிய PDF-ஐப் பதிவிறக்க, அதைத் திறக்கவும்.", button: "சான்றிதழைத் திறக்கவும்" },
    reminder: { subject: "உங்கள் சான்றிதழ் காத்திருக்கிறது – {issuer}", heading: "உங்கள் சான்றிதழை இன்னும் திறக்கவில்லை", body: "{issuer} உங்களுக்குச் சான்றிதழ் வழங்கியுள்ளது. PDF-ஐப் பதிவிறக்க, அதைத் திறக்கவும்.", button: "சான்றிதழைத் திறக்கவும்" },
    expiry: { subject: "உங்கள் சான்றிதழ் {date} வரை செல்லும் – {issuer}", heading: "உங்கள் சான்றிதழின் செல்லுபடிக்காலம் விரைவில் முடிகிறது", body: "{issuer} வழங்கிய உங்கள் சான்றிதழ் {date} வரை செல்லுபடியாகும். அதன் பிறகும் அதன் பதிவைச் சரிபார்க்கலாம்.", button: "சான்றிதழைப் பார்க்கவும்" },
    share: { subject: "உங்கள் சான்றிதழைப் பகிரவும் – {issuer}", heading: "உங்கள் சான்றிதழைப் பகிரவும்", body: "{issuer} வழங்கிய உங்கள் சான்றிதழைப் பதிவிறக்கியுள்ளீர்கள். அதை LinkedIn-இல் சேர்க்கலாம் அல்லது WhatsApp-இல் அனுப்பலாம்.", button: "சான்றிதழைப் பகிரவும்" },
    declined: { subject: "உங்கள் கோரிக்கைக்குப் பதில் – {issuer}", heading: "உங்கள் சான்றிதழ் மாற்றப்படவில்லை", body: "சான்றிதழைத் திருத்தக் கோரிய உங்கள் கோரிக்கையை {issuer} பார்த்தது. சான்றிதழ் மாற்றப்படவில்லை.", button: "சான்றிதழைத் திறக்கவும்" },
    whatsapp: "வணக்கம் {{1}}, {{2}} உங்களுக்குச் சான்றிதழ் வழங்கியுள்ளது. அதன் குறியீடு {{3}}. பதிவிறக்க அல்லது பகிர, அதைத் திறக்கவும். இனி செய்திகள் வேண்டாம் எனில் STOP என்று பதிலளிக்கவும்.",
  },
  te: {
    hello: "నమస్తే {name},", code: "సర్టిఫికెట్ కోడ్: {code}. దీనితో ఎవరైనా సర్టిఫికెట్‌ను ధ్రువీకరించవచ్చు.",
    private: "ఈ లింక్ మీ కోసం మాత్రమే. ఇతరులు సర్టిఫికెట్‌ను సరిచూడడానికి, దాని ధ్రువీకరణ పేజీని షేర్ చేయండి.",
    ignore: "ఈ ఇమెయిల్ మీ కోసం కాకపోతే, దీన్ని పట్టించుకోకండి.",
    note: "వారి సందేశం: {note}", sentBy: "పంపినది Qertiva, జారీ చేసిన సంస్థ: {issuer}.", sentFor: "జారీ చేసిన సంస్థ: {issuer}.", stop: "ఈ ఇమెయిల్‌లను ఆపండి: {issuer}",
    certificate: { subject: "మీ సర్టిఫికెట్ – {issuer}", heading: "మీ సర్టిఫికెట్ సిద్ధంగా ఉంది", body: "{issuer} మీకు సర్టిఫికెట్ జారీ చేసింది. PDF డౌన్‌లోడ్ చేయడానికి లేదా షేర్ చేయడానికి దాన్ని తెరవండి.", button: "సర్టిఫికెట్ తెరవండి" },
    corrected: { subject: "సరిదిద్దిన మీ సర్టిఫికెట్ – {issuer}", heading: "మీ సర్టిఫికెట్ సరిదిద్దబడింది", body: "{issuer} మీ సర్టిఫికెట్‌ను సరిదిద్దింది. కోడ్, QR కోడ్ మారలేదు. కొత్త PDF డౌన్‌లోడ్ చేయడానికి దాన్ని తెరవండి.", button: "సర్టిఫికెట్ తెరవండి" },
    reminder: { subject: "మీ సర్టిఫికెట్ ఎదురుచూస్తోంది – {issuer}", heading: "మీరు ఇంకా మీ సర్టిఫికెట్ తెరవలేదు", body: "{issuer} మీకు సర్టిఫికెట్ జారీ చేసింది. PDF డౌన్‌లోడ్ చేయడానికి దాన్ని తెరవండి.", button: "సర్టిఫికెట్ తెరవండి" },
    expiry: { subject: "మీ సర్టిఫికెట్ {date} వరకు చెల్లుతుంది – {issuer}", heading: "మీ సర్టిఫికెట్ చెల్లుబాటు త్వరలో ముగుస్తుంది", body: "{issuer} జారీ చేసిన మీ సర్టిఫికెట్ {date} వరకు చెల్లుతుంది. ఆ తర్వాత కూడా దాని రికార్డును ధ్రువీకరించవచ్చు.", button: "సర్టిఫికెట్ చూడండి" },
    share: { subject: "మీ సర్టిఫికెట్‌ను షేర్ చేయండి – {issuer}", heading: "మీ సర్టిఫికెట్‌ను షేర్ చేయండి", body: "{issuer} జారీ చేసిన మీ సర్టిఫికెట్‌ను డౌన్‌లోడ్ చేశారు. దాన్ని LinkedIn లో చేర్చవచ్చు లేదా WhatsApp లో పంపవచ్చు.", button: "సర్టిఫికెట్ షేర్ చేయండి" },
    declined: { subject: "మీ అభ్యర్థనకు సమాధానం – {issuer}", heading: "మీ సర్టిఫికెట్ మార్చబడలేదు", body: "సర్టిఫికెట్‌ను సరిదిద్దమని మీరు చేసిన అభ్యర్థనను {issuer} పరిశీలించింది. సర్టిఫికెట్‌ను మార్చలేదు.", button: "సర్టిఫికెట్ తెరవండి" },
    whatsapp: "నమస్తే {{1}}, {{2}} మీకు సర్టిఫికెట్ జారీ చేసింది. దాని కోడ్ {{3}}. డౌన్‌లోడ్ లేదా షేర్ చేయడానికి దాన్ని తెరవండి. ఇకపై సందేశాలు వద్దనుకుంటే STOP అని రిప్లై ఇవ్వండి.",
  },
  kn: {
    hello: "ನಮಸ್ಕಾರ {name},", code: "ಪ್ರಮಾಣಪತ್ರ ಕೋಡ್: {code}. ಇದರಿಂದ ಯಾರು ಬೇಕಾದರೂ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಪರಿಶೀಲಿಸಬಹುದು.",
    private: "ಈ ಲಿಂಕ್ ನಿಮಗೆ ಮಾತ್ರ. ಇತರರು ಪ್ರಮಾಣಪತ್ರವನ್ನು ಪರಿಶೀಲಿಸಲು, ಅದರ ಪರಿಶೀಲನಾ ಪುಟವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ.",
    ignore: "ಈ ಇಮೇಲ್ ನಿಮಗಾಗಿ ಅಲ್ಲದಿದ್ದರೆ, ಇದನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ.",
    note: "ಅವರ ಸಂದೇಶ: {note}", sentBy: "ಕಳುಹಿಸಿದವರು Qertiva, ನೀಡಿದ ಸಂಸ್ಥೆ: {issuer}.", sentFor: "ನೀಡಿದ ಸಂಸ್ಥೆ: {issuer}.", stop: "ಈ ಇಮೇಲ್‌ಗಳನ್ನು ನಿಲ್ಲಿಸಿ: {issuer}",
    certificate: { subject: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರ – {issuer}", heading: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರ ಸಿದ್ಧವಾಗಿದೆ", body: "{issuer} ನಿಮಗೆ ಪ್ರಮಾಣಪತ್ರ ನೀಡಿದೆ. PDF ಡೌನ್‌ಲೋಡ್ ಮಾಡಲು ಅಥವಾ ಹಂಚಿಕೊಳ್ಳಲು ಅದನ್ನು ತೆರೆಯಿರಿ.", button: "ಪ್ರಮಾಣಪತ್ರ ತೆರೆಯಿರಿ" },
    corrected: { subject: "ಸರಿಪಡಿಸಿದ ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರ – {issuer}", heading: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಸರಿಪಡಿಸಲಾಗಿದೆ", body: "{issuer} ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಸರಿಪಡಿಸಿದೆ. ಕೋಡ್ ಮತ್ತು QR ಕೋಡ್ ಬದಲಾಗಿಲ್ಲ. ಹೊಸ PDF ಡೌನ್‌ಲೋಡ್ ಮಾಡಲು ಅದನ್ನು ತೆರೆಯಿರಿ.", button: "ಪ್ರಮಾಣಪತ್ರ ತೆರೆಯಿರಿ" },
    reminder: { subject: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರ ಕಾಯುತ್ತಿದೆ – {issuer}", heading: "ನೀವು ಇನ್ನೂ ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವನ್ನು ತೆರೆದಿಲ್ಲ", body: "{issuer} ನಿಮಗೆ ಪ್ರಮಾಣಪತ್ರ ನೀಡಿದೆ. PDF ಡೌನ್‌ಲೋಡ್ ಮಾಡಲು ಅದನ್ನು ತೆರೆಯಿರಿ.", button: "ಪ್ರಮಾಣಪತ್ರ ತೆರೆಯಿರಿ" },
    expiry: { subject: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರ {date} ರವರೆಗೆ ಮಾನ್ಯ – {issuer}", heading: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರದ ಮಾನ್ಯತೆ ಶೀಘ್ರದಲ್ಲೇ ಮುಗಿಯುತ್ತದೆ", body: "{issuer} ನೀಡಿದ ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರ {date} ರವರೆಗೆ ಮಾನ್ಯವಾಗಿರುತ್ತದೆ. ಅದರ ನಂತರವೂ ಅದರ ದಾಖಲೆಯನ್ನು ಪರಿಶೀಲಿಸಬಹುದು.", button: "ಪ್ರಮಾಣಪತ್ರ ನೋಡಿ" },
    share: { subject: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ – {issuer}", heading: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ", body: "{issuer} ನೀಡಿದ ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಡೌನ್‌ಲೋಡ್ ಮಾಡಿದ್ದೀರಿ. ಅದನ್ನು LinkedIn ಗೆ ಸೇರಿಸಬಹುದು ಅಥವಾ WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಬಹುದು.", button: "ಪ್ರಮಾಣಪತ್ರ ಹಂಚಿಕೊಳ್ಳಿ" },
    declined: { subject: "ನಿಮ್ಮ ವಿನಂತಿಗೆ ಉತ್ತರ – {issuer}", heading: "ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರವನ್ನು ಬದಲಾಯಿಸಿಲ್ಲ", body: "ಪ್ರಮಾಣಪತ್ರವನ್ನು ಸರಿಪಡಿಸಲು ನೀವು ಮಾಡಿದ ವಿನಂತಿಯನ್ನು {issuer} ಪರಿಶೀಲಿಸಿದೆ. ಪ್ರಮಾಣಪತ್ರವನ್ನು ಬದಲಾಯಿಸಿಲ್ಲ.", button: "ಪ್ರಮಾಣಪತ್ರ ತೆರೆಯಿರಿ" },
    whatsapp: "ನಮಸ್ಕಾರ {{1}}, {{2}} ನಿಮಗೆ ಪ್ರಮಾಣಪತ್ರ ನೀಡಿದೆ. ಅದರ ಕೋಡ್ {{3}}. ಡೌನ್‌ಲೋಡ್ ಮಾಡಲು ಅಥವಾ ಹಂಚಿಕೊಳ್ಳಲು ಅದನ್ನು ತೆರೆಯಿರಿ. ಮುಂದೆ ಸಂದೇಶಗಳು ಬೇಡವಾದರೆ STOP ಎಂದು ಉತ್ತರಿಸಿ.",
  },
  ml: {
    hello: "നമസ്കാരം {name},", code: "സർട്ടിഫിക്കറ്റ് കോഡ്: {code}. ഇതുപയോഗിച്ച് ആർക്കും സർട്ടിഫിക്കറ്റ് പരിശോധിക്കാം.",
    private: "ഈ ലിങ്ക് നിങ്ങൾക്ക് മാത്രമുള്ളതാണ്. മറ്റുള്ളവർക്ക് സർട്ടിഫിക്കറ്റ് പരിശോധിക്കാൻ, അതിന്റെ പരിശോധനാ പേജ് പങ്കിടുക.",
    ignore: "ഈ ഇമെയിൽ നിങ്ങൾക്കുള്ളതല്ലെങ്കിൽ, അവഗണിക്കുക.",
    note: "അവരുടെ സന്ദേശം: {note}", sentBy: "അയച്ചത് Qertiva, നൽകിയ സ്ഥാപനം: {issuer}.", sentFor: "നൽകിയ സ്ഥാപനം: {issuer}.", stop: "ഈ ഇമെയിലുകൾ നിർത്തുക: {issuer}",
    certificate: { subject: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് – {issuer}", heading: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് തയ്യാറാണ്", body: "{issuer} നിങ്ങൾക്ക് സർട്ടിഫിക്കറ്റ് നൽകിയിരിക്കുന്നു. PDF ഡൗൺലോഡ് ചെയ്യാനോ പങ്കിടാനോ അത് തുറക്കുക.", button: "സർട്ടിഫിക്കറ്റ് തുറക്കുക" },
    corrected: { subject: "തിരുത്തിയ നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് – {issuer}", heading: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് തിരുത്തി", body: "{issuer} നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് തിരുത്തി. കോഡും QR കോഡും മാറിയിട്ടില്ല. പുതിയ PDF ഡൗൺലോഡ് ചെയ്യാൻ അത് തുറക്കുക.", button: "സർട്ടിഫിക്കറ്റ് തുറക്കുക" },
    reminder: { subject: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് കാത്തിരിക്കുന്നു – {issuer}", heading: "നിങ്ങൾ ഇതുവരെ സർട്ടിഫിക്കറ്റ് തുറന്നിട്ടില്ല", body: "{issuer} നിങ്ങൾക്ക് സർട്ടിഫിക്കറ്റ് നൽകിയിരിക്കുന്നു. PDF ഡൗൺലോഡ് ചെയ്യാൻ അത് തുറക്കുക.", button: "സർട്ടിഫിക്കറ്റ് തുറക്കുക" },
    expiry: { subject: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റിന്റെ കാലാവധി {date} വരെ – {issuer}", heading: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റിന്റെ കാലാവധി ഉടൻ തീരും", body: "{issuer} നൽകിയ നിങ്ങളുടെ സർട്ടിഫിക്കറ്റിന് {date} വരെ കാലാവധിയുണ്ട്. അതിനു ശേഷവും അതിന്റെ രേഖ പരിശോധിക്കാം.", button: "സർട്ടിഫിക്കറ്റ് കാണുക" },
    share: { subject: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് പങ്കിടുക – {issuer}", heading: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് പങ്കിടുക", body: "{issuer} നൽകിയ നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് ഡൗൺലോഡ് ചെയ്തു. അത് LinkedIn-ൽ ചേർക്കാം അല്ലെങ്കിൽ WhatsApp-ൽ അയയ്ക്കാം.", button: "സർട്ടിഫിക്കറ്റ് പങ്കിടുക" },
    declined: { subject: "നിങ്ങളുടെ അഭ്യർത്ഥനയ്ക്കുള്ള മറുപടി – {issuer}", heading: "നിങ്ങളുടെ സർട്ടിഫിക്കറ്റ് മാറ്റിയിട്ടില്ല", body: "സർട്ടിഫിക്കറ്റ് തിരുത്താനുള്ള നിങ്ങളുടെ അഭ്യർത്ഥന {issuer} പരിശോധിച്ചു. സർട്ടിഫിക്കറ്റ് മാറ്റിയിട്ടില്ല.", button: "സർട്ടിഫിക്കറ്റ് തുറക്കുക" },
    whatsapp: "നമസ്കാരം {{1}}, {{2}} നിങ്ങൾക്ക് സർട്ടിഫിക്കറ്റ് നൽകിയിരിക്കുന്നു. അതിന്റെ കോഡ് {{3}} ആണ്. ഡൗൺലോഡ് ചെയ്യാനോ പങ്കിടാനോ അത് തുറക്കുക. ഇനി സന്ദേശങ്ങൾ വേണ്ടെങ്കിൽ STOP എന്ന് മറുപടി അയയ്ക്കുക.",
  },
  bn: {
    hello: "নমস্কার {name},", code: "সার্টিফিকেট কোড: {code}। এটি দিয়ে যে কেউ সার্টিফিকেট যাচাই করতে পারেন।",
    private: "এই লিঙ্ক শুধু আপনার জন্য। অন্য কাউকে সার্টিফিকেট দেখাতে হলে তার যাচাইকরণ পেজটি শেয়ার করুন।",
    ignore: "এই ইমেল আপনার জন্য না হলে উপেক্ষা করুন।",
    note: "তাদের বার্তা: {note}", sentBy: "{issuer}-এর পক্ষ থেকে Qertiva পাঠিয়েছে।", sentFor: "{issuer}-এর পক্ষ থেকে পাঠানো।", stop: "{issuer}-এর ইমেল বন্ধ করুন",
    certificate: { subject: "{issuer} থেকে আপনার সার্টিফিকেট", heading: "আপনার সার্টিফিকেট তৈরি", body: "{issuer} আপনাকে একটি সার্টিফিকেট দিয়েছে। PDF ডাউনলোড বা শেয়ার করতে এটি খুলুন।", button: "সার্টিফিকেট খুলুন" },
    corrected: { subject: "{issuer} থেকে আপনার সংশোধিত সার্টিফিকেট", heading: "আপনার সার্টিফিকেট সংশোধন করা হয়েছে", body: "{issuer} আপনার সার্টিফিকেট সংশোধন করেছে। কোড ও QR কোড একই আছে। নতুন PDF ডাউনলোড করতে এটি খুলুন।", button: "সার্টিফিকেট খুলুন" },
    reminder: { subject: "{issuer} থেকে আপনার সার্টিফিকেট অপেক্ষা করছে", heading: "আপনি এখনও আপনার সার্টিফিকেট খোলেননি", body: "{issuer} আপনাকে একটি সার্টিফিকেট দিয়েছে। PDF ডাউনলোড করতে এটি খুলুন।", button: "সার্টিফিকেট খুলুন" },
    expiry: { subject: "{issuer} থেকে আপনার সার্টিফিকেটের মেয়াদ {date} পর্যন্ত", heading: "আপনার সার্টিফিকেটের মেয়াদ শিগগির শেষ হবে", body: "{issuer} থেকে পাওয়া আপনার সার্টিফিকেটের মেয়াদ {date} পর্যন্ত। তার পরেও এর রেকর্ড যাচাই করা যাবে।", button: "সার্টিফিকেট দেখুন" },
    share: { subject: "{issuer} থেকে পাওয়া আপনার সার্টিফিকেট শেয়ার করুন", heading: "আপনার সার্টিফিকেট শেয়ার করুন", body: "আপনি {issuer} থেকে পাওয়া সার্টিফিকেট ডাউনলোড করেছেন। এটি LinkedIn-এ যোগ করতে বা WhatsApp-এ পাঠাতেও পারেন।", button: "সার্টিফিকেট শেয়ার করুন" },
    declined: { subject: "{issuer} আপনার অনুরোধের উত্তর দিয়েছে", heading: "আপনার সার্টিফিকেট বদলানো হয়নি", body: "{issuer} সার্টিফিকেট সংশোধনের জন্য আপনার অনুরোধ দেখেছে এবং সার্টিফিকেট বদলায়নি।", button: "সার্টিফিকেট খুলুন" },
    whatsapp: "নমস্কার {{1}}, {{2}} আপনাকে একটি সার্টিফিকেট দিয়েছে। এর কোড {{3}}। ডাউনলোড বা শেয়ার করতে এটি খুলুন। আর বার্তা না পেতে STOP লিখে উত্তর দিন।",
  },
};

/** English for a language Qertiva does not have. The caller sends only signed-off languages: see isSignedOff. */
export const deliveryText = (lang: string): DeliveryText => written[lang as LanguageCode] ?? written.en;
