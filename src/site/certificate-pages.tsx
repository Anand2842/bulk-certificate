import type { ReactNode } from "react";
import { FREE_CERTIFICATES } from "@/lib/pricing";
import { Block, Faqs, Generator, Intro, Related, Samples, StartButton, Table, Wording, type Faq, type SitePage } from "./site";
import { designSignupPath } from "@/lib/certificate-designs";
import { isSignedOff } from "@/lib/verify-languages";

type CertificatePage = {
  slug: string;
  label: string;
  heading: string;
  title: string;
  description: string;
  intro: ReactNode;
  designs: string[];
  /** What goes on the certificate, and why. */
  parts: [string, string][];
  wording: { text: string; lang?: string }[];
  /** A sheet that works as it is: the heading row, then two people. */
  sheet: string[][];
  care: { title: string; body: ReactNode };
  faqs: Faq[];
  related: string[];
  /** Kept off the website, and out of every list and link. */
  draft?: boolean;
};

/** Nothing here offers or shows Hindi or Marathi until a native speaker has signed it off. It then appears by itself. */
const when = <T,>(code: string, ...items: T[]) => isSignedOff(code) ? items : [];

const base = "/certificate-templates";

const pages: CertificatePage[] = [
  {
    slug: "coaching-institute-certificate-template", label: "Coaching institutes",
    heading: "Coaching institute certificate template",
    title: "Coaching Institute Certificate Template with QR Code | Qertiva",
    description: "Certificate templates for coaching institutes: merit, topper, achievement and course completion. Wording, fields and a sheet layout, each with a QR code.",
    intro: <p>Coaching institutes usually need three certificates: one for finishing a course, one for merit in a test series, and one for the toppers. Here are designs for each, the wording to use, and a sheet layout that fills a whole batch at once.</p>,
    designs: ["coaching-topper", "coaching-merit", "coaching-achiever", "coaching-course"],
    parts: [
      ["Student’s full name", "As written on the admission form, so it matches other documents."],
      ["Exam, subject or batch", "“Class 12 Physics” or “JEE Mains test series”, not just “Science”."],
      ["Result, if you award merit", "State the rank or marks and the test they came from."],
      ["Session or date", "The academic session, or the date of the result."],
      ["Institute name and branch", "Useful when several branches share one name."],
      ["QR code and code number", "A parent or school can check it without calling the front desk."],
    ],
    wording: [
      { text: "This certificate is awarded to [name] for securing Rank [rank] in the [test series] conducted by [institute], [branch], in the session 2026–27." },
      { text: "This is to certify that [name] has completed the [course] programme at [institute] from [start date] to [end date]." },
    ],
    sheet: [["Name", "Exam", "Rank", "Date"], ["Aarav Sharma", "Class 12 Physics", "1", "12 January 2027"], ["Ishita Rao", "Class 12 Physics", "2", "12 January 2027"]],
    care: { title: "Merit and completion are different certificates", body: <p>If every student gets a “merit” certificate, it stops meaning anything. Give everyone who attended a completion certificate, and keep merit for a stated result. You can put both in one upload: add a column called “Design” with the kind of certificate each student gets, then match each value to a design.</p> },
    faqs: [
      { question: "Can toppers and other students be in the same sheet?", answer: "Yes. Add a design column with a value such as Topper or Completion in each row, then choose a design for each value during review." },
      { question: "Can I add the institute’s logo and the director’s signature?", answer: "Yes. The template builder takes images for a logo, a signature and a seal, and you place them where you want." },
      { question: "Can I issue the certificates branch by branch?", answer: "Yes. Upload one sheet per branch, or keep the branch as a column and print it on the certificate." },
    ],
    related: ["computer-course-certificate-format", "participation-certificate-template-hindi", "training-completion-certificate-format-india"],
  },
  {
    slug: "computer-course-certificate-format", label: "Computer courses",
    heading: "Computer course certificate format",
    title: "Computer Course Certificate Format with Samples | Qertiva",
    description: "The format for a computer course certificate: name, course, duration, grade and institute details. Sample wording and four designs for IT training centres.",
    intro: <p>A computer course certificate has one job: tell an employer what the student can do. That means the course, its length and the software covered. Below is a format that covers it, with four designs for IT training centres.</p>,
    designs: ["it-course", "it-software", "it-proficiency", "it-security"],
    parts: [
      ["Student’s full name", "Match the spelling on the student’s ID."],
      ["Course name in full", "“Diploma in Computer Applications (DCA)” is clearer than “DCA”."],
      ["Duration", "Months or hours. “6 months (180 hours)” answers the next question too."],
      ["Software or skills covered", "Tally, MS Excel, Python. This is what employers search for."],
      ["Grade, if you give one", "Keep the scale printed on the certificate or in your records."],
      ["Centre name and address", "Add the centre code if you are part of a franchise."],
      ["QR code and code number", "Lets an employer compare the certificate with your record in one scan."],
    ],
    wording: [
      { text: "This is to certify that [name] has successfully completed the [course] at [institute], [city], from [start date] to [end date], with grade [grade]." },
      { text: "This is to certify that [name] has completed [hours] hours of training in [software] and has shown working proficiency in its use." },
    ],
    sheet: [["Name", "Course", "Duration", "Grade", "Date"], ["Neha Verma", "Diploma in Computer Applications", "6 months", "A", "12 January 2027"], ["Arjun Nair", "Tally and GST Accounting", "3 months", "A+", "12 January 2027"]],
    care: { title: "Only claim recognition you have", body: <p>A private centre can issue its own course certificate. Do not add the name or logo of NIELIT, NSDC, a university or a government scheme unless your centre is authorised for that course. If you are, print the authorisation number so it can be checked.</p> },
    faqs: [
      { question: "What is the difference between a completion and a proficiency certificate?", answer: "Completion says the student finished the course. Proficiency says they were tested and can use the skill. Use the second only if you held a test." },
      { question: "Can one upload cover several courses?", answer: "Yes. Keep the course name in a column and each certificate prints its own course." },
      { question: "Is the certificate a PDF?", answer: "Yes. You can download each certificate as a PDF, or the whole batch as a ZIP file." },
    ],
    related: ["training-completion-certificate-format-india", "coaching-institute-certificate-template", "internship-certificate-format"],
  },
  {
    slug: "beauty-course-certificate-template", label: "Beauty courses",
    heading: "Beauty course certificate template",
    title: "Beauty Course Certificate Template: Makeup, Hair, Skin | Qertiva",
    description: "Certificate templates for beauty academies: makeup artistry, hair styling and skin care. Wording and fields, with a QR code on each.",
    intro: <p>Students frame a beauty certificate in their parlour and show it to brides and salon owners. So it has to look good on a wall and say exactly which course it was for. These designs cover makeup, hair and skin care.</p>,
    designs: ["beauty-makeup", "beauty-hair", "beauty-skincare", ...when("hi", "beauty-hindi")],
    parts: [
      ["Student’s full name", "As the student wants it on the wall. Check the spelling with them."],
      ["Exact course", "“Professional Bridal Makeup” tells a client more than “Beautician Course”."],
      ["Level", "Basic, advanced or professional, if your academy uses levels."],
      ["Duration", "Weeks or hours, including practical sessions."],
      ["Academy and trainer", "The trainer’s name matters in this trade."],
      ["QR code and code number", "A client can scan the framed certificate on the parlour wall."],
    ],
    wording: [
      { text: "This is to certify that [name] has successfully completed the [level] course in [course] at [academy], including [hours] hours of practical training under [trainer]." },
      ...when("hi", { text: "यह प्रमाणित किया जाता है कि [नाम] ने [अकादमी] से [पाठ्यक्रम] का पाठ्यक्रम सफलतापूर्वक पूरा किया है।", lang: "hi" }),
    ],
    sheet: [["Name", "Course", "Level", "Date"], ["Simran Kaur", "Professional Bridal Makeup", "Advanced", "12 January 2027"], ["Pooja Shetty", "Hair Cutting and Styling", "Basic", "12 January 2027"]],
    care: { title: "Printing it for a frame", body: <p>Choose A4 landscape and print at actual size on thick paper, about 250 to 300 gsm. Keep the QR code at least 2 cm wide and scan one printed copy before you run the batch. Glossy lamination can reflect light and make a code harder to scan, so test the finish as well.</p> },
    faqs: [
      ...when("hi", { question: "Can the course name be in Hindi?", answer: "Yes. Names and course titles in Hindi print correctly, and one of the beauty designs is written entirely in Hindi." }),
      { question: "Can I use a brand’s name on the certificate?", answer: "Only with that brand’s permission. Naming a product line you trained with is not the same as being certified by the brand." },
      { question: "Can I make just one certificate?", answer: "Yes. You can type the details for one student by hand. No spreadsheet is needed." },
    ],
    related: ["tailoring-course-certificate-format", "workshop-certificate-template", "training-completion-certificate-format-india"],
  },
  {
    slug: "training-completion-certificate-format-india", label: "Training completion",
    heading: "Training completion certificate format for India",
    title: "Training Completion Certificate Format India, with Wording | Qertiva",
    description: "A training completion certificate format for Indian companies and training centres. What to include, sample wording, a sheet layout and QR verification.",
    intro: <p>A training completion certificate records that a person attended and finished a named programme. It is used in employee files, audits and job applications, so dates and hours matter more than decoration. This is a format that works for companies and training centres.</p>,
    designs: ["corporate-training", "training-completion", "skills-trade", "skills-agriculture"],
    parts: [
      ["Participant’s full name", "Add an employee ID if two people share a name."],
      ["Programme title", "The title used in your training calendar or records."],
      ["Dates and hours", "Start date, end date and total hours."],
      ["Mode and place", "Classroom, on site or online."],
      ["Trainer or training partner", "Name the person or organisation that delivered it."],
      ["Authorised signatory", "Name and designation, not only a signature."],
      ["QR code and code number", "An auditor can check it against the original record."],
    ],
    wording: [
      { text: "This is to certify that [name] has successfully completed the training programme on [programme], conducted by [organisation] from [start date] to [end date] ([hours] hours)." },
      { text: "This is to certify that [name], Employee ID [ID], has attended and completed [programme] on [date] at [location]." },
    ],
    sheet: [["Name", "Employee ID", "Programme", "Hours", "Date"], ["Vikram Rao", "00124", "Information Security Awareness", "4", "12 January 2027"], ["Divya Menon", "00131", "Information Security Awareness", "4", "12 January 2027"]],
    care: { title: "Attended, completed or competent?", body: <p>Pick the word that is true. “Attended” means the person was there. “Completed” means they finished every session. “Competent” means they were assessed. For safety and compliance training, check what the rule or your auditor asks for, because a completion certificate alone may not be enough.</p> },
    faqs: [
      { question: "Is there one official format in India?", answer: "No single format covers all training. Government schemes and some regulated trades have their own. For your own programmes, you decide the layout." },
      { question: "Will an employee ID such as 00124 keep its zeros?", answer: "Yes in a CSV file, if the zeros are in the file. In Excel, format the column as Text before typing, or Excel removes them." },
      { question: "What if someone’s name is wrong?", answer: "Correct the name on the issued certificate. The QR code stays the same and shows the new name." },
    ],
    related: ["computer-course-certificate-format", "employee-appreciation-certificate-format", "workshop-certificate-template"],
  },
  {
    slug: "participation-certificate-template-hindi", label: "Hindi participation", draft: !isSignedOff("hi"),
    heading: "Participation certificate template in Hindi",
    title: "Participation Certificate Template Hindi | सहभागिता प्रमाणपत्र | Qertiva",
    description: "सहभागिता प्रमाणपत्र: a participation certificate template in Hindi for schools, colleges and events. Hindi wording, names in Devanagari and a QR code.",
    intro: <>
      <p lang="hi">विद्यालय, महाविद्यालय और संस्थाओं के कार्यक्रमों के लिए हिंदी में सहभागिता प्रमाणपत्र। नाम, कार्यक्रम और दिनांक देवनागरी में छपते हैं।</p>
      <p>This is a participation certificate in Hindi for schools, colleges and events. Names, event titles and dates print in Devanagari, and each certificate has its own QR code.</p>
    </>,
    designs: ["event-hindi", "coaching-hindi", "skills-hindi", "healthcare-hindi"],
    parts: [
      ["प्रतिभागी का नाम", "Participant’s name, in Devanagari or English."],
      ["कार्यक्रम का नाम", "Event name, such as वार्षिक विज्ञान प्रदर्शनी (annual science exhibition)."],
      ["दिनांक", "Date, such as 12 जनवरी 2027."],
      ["आयोजक", "Organiser: the school, college or institution."],
      ["हस्ताक्षर", "Signature of the principal or organiser."],
    ],
    wording: [
      { text: "यह प्रमाणित किया जाता है कि [नाम] ने [संस्था] द्वारा दिनांक [दिनांक] को आयोजित [कार्यक्रम] में भाग लिया। हम इनके उज्ज्वल भविष्य की कामना करते हैं।", lang: "hi" },
      { text: "प्रमाणित किया जाता है कि कक्षा [कक्षा] के विद्यार्थी [नाम] ने [प्रतियोगिता] प्रतियोगिता में सहभागिता की।", lang: "hi" },
    ],
    sheet: [["नाम", "कार्यक्रम", "दिनांक"], ["रोहित वर्मा", "वार्षिक विज्ञान प्रदर्शनी", "12 जनवरी 2027"], ["सीमा यादव", "वार्षिक विज्ञान प्रदर्शनी", "12 जनवरी 2027"]],
    care: { title: "Typing Hindi names so they print properly", body: <p>Type names in Unicode, for example with Google Input Tools or the Hindi keyboard on your phone. Text typed in an old font such as Kruti Dev looks like Hindi only while that font is installed, and turns into English letters elsewhere. If you save the sheet as a CSV from Excel, choose “CSV UTF-8”.</p> },
    faqs: [
      { question: "Can one batch have Hindi and English names?", answer: "Yes. Each name prints in the script used in your sheet." },
      ...when("mr", { question: "Is there a Marathi design?", answer: "Yes, for training certificates. You can also upload your own Marathi or Hindi artwork and place the names on it." }),
      { question: "What is the difference between सहभागिता and योग्यता प्रमाणपत्र?", answer: "सहभागिता is for taking part. योग्यता is for merit, so it should go with a result." },
    ],
    related: ["workshop-certificate-template", "volunteer-certificate-format", "coaching-institute-certificate-template"],
  },
  {
    slug: "internship-certificate-format", label: "Internships",
    heading: "Internship certificate format",
    title: "Internship Certificate Format with Sample Wording | Qertiva",
    description: "An internship certificate format colleges and employers can check: role, dates, department and signatory. Sample wording for companies, with a QR code.",
    intro: <p>Colleges ask interns for a certificate with exact dates, and future employers want to check it. A good internship certificate helps with both. Here is the format, wording for companies of any size, and a design you can fill for a whole intern batch.</p>,
    designs: ["internship", "corporate-training"],
    parts: [
      ["Intern’s full name", "Add the college and roll number if the college asks for them."],
      ["Role and department", "“Product Design Intern, Mobile team” says more than “Intern”."],
      ["Start and end date", "Many colleges count weeks, so give full dates."],
      ["Work done", "One line on the project. Leave out anything confidential."],
      ["Company name and address", "The registered name, not only the brand."],
      ["Signatory", "Name, designation and contact of the manager or HR."],
      ["QR code and code number", "The next employer can check it without writing to you."],
    ],
    wording: [
      { text: "This is to certify that [name], a student of [college], has completed an internship as [role] with [company] from [start date] to [end date]. During this period, [name] worked on [project]." },
      { text: "[Name] interned with the [department] team at [company] for [number] weeks, from [start date] to [end date]. We thank [name] for the work done and wish them well." },
    ],
    sheet: [["Name", "Role", "Period", "College"], ["Kabir Shah", "Product Design Intern", "1 November to 31 December 2026", "Example College, Pune"], ["Meera Iyer", "Data Analyst Intern", "1 November to 31 December 2026", "Example College, Pune"]],
    care: { title: "A certificate is not an experience letter", body: <p>The certificate confirms the internship. An experience or recommendation letter goes further and gives an opinion of the work. Keep praise out of the certificate unless you would say the same for every intern in the batch, and write a separate letter for the ones you want to recommend.</p> },
    faqs: [
      { question: "Should the certificate mention the stipend?", answer: "Usually not. Colleges ask for dates and the role. Put pay in the offer letter." },
      { question: "Can an intern add it to LinkedIn?", answer: "Yes. The verification page has a LinkedIn button and the details to copy into the certifications section." },
      { question: "What if an intern leaves early?", answer: "Give the real end date. If a certificate was issued by mistake, you can revoke it, and the scan will say so." },
    ],
    related: ["employee-appreciation-certificate-format", "training-completion-certificate-format-india", "computer-course-certificate-format"],
  },
  {
    slug: "workshop-certificate-template", label: "Workshops and seminars",
    heading: "Workshop certificate template",
    title: "Workshop Certificate Template for Participants and Speakers | Qertiva",
    description: "Workshop and seminar certificate templates for participants, speakers and organisers. Sample wording, a sheet layout and a QR code on every certificate.",
    intro: <p>A workshop needs at least two certificates: one for participants and one for speakers. Prepare both before the event and you can send them the same day, while people still want to post about it.</p>,
    designs: ["event-workshop", "participation", "event-appreciation", "signal"],
    parts: [
      ["Participant’s full name", "Take it from the registration form, and ask people to type it as they want it printed."],
      ["Role", "Participant, speaker, volunteer or organiser."],
      ["Workshop title", "The same title as the poster."],
      ["Date and length", "“Two-day workshop, 10–11 January 2027”."],
      ["Organiser and venue", "Department and college, or the company."],
      ["QR code and code number", "Colleges can check it when a student claims activity points."],
    ],
    wording: [
      { text: "This is to certify that [name] took part in the [number]-day workshop on [topic], organised by [organiser] at [venue] on [date]." },
      { text: "Presented to [name] with thanks for leading the session “[session title]” at [workshop], organised by [organiser] on [date]." },
    ],
    sheet: [["Name", "Role", "Workshop", "Date"], ["Rahul Joshi", "Participant", "Design Thinking for Beginners", "10 January 2027"], ["Meera Iyer", "Speaker", "Design Thinking for Beginners", "10 January 2027"]],
    care: { title: "Use the attendance list, not the registration list", body: <p>Many people register and do not come. Mark attendance on the day and delete the rows of anyone absent before you upload. Every row becomes a certificate that your organisation vouches for.</p> },
    faqs: [
      { question: "Can I use the sheet from my Google Form?", answer: "Yes. Open the responses in Google Sheets and download them as CSV or Excel, then upload that file. A direct connection is not available yet." },
      { question: "Can speakers and participants have different designs?", answer: "Yes. Use the role column as the design column and match each role to a design." },
      { question: "How many people can one batch cover?", answer: "Up to 10,000 people in one upload." },
    ],
    related: ["volunteer-certificate-format", "participation-certificate-template-hindi", "internship-certificate-format"],
  },
  {
    slug: "volunteer-certificate-format", label: "Volunteers and NGOs",
    heading: "Volunteer certificate format",
    title: "Volunteer Certificate Format for NGOs and Colleges | Qertiva",
    description: "A volunteer certificate format for NGOs, NSS units and college events. What to include, hours served, sample wording and a QR code anyone can check.",
    intro: <p>Volunteers use this certificate for college credit, scholarships and job applications. The detail that makes it useful is hours: what the person did, and for how long. Here is a format for NGOs, college units and event teams.</p>,
    designs: ["event-volunteer", "event-appreciation", "appreciation", "verdant"],
    parts: [
      ["Volunteer’s full name", "As on their college or ID record."],
      ["Event or cause", "“Community Health Camp, Nashik”."],
      ["What they did", "Registration desk, teaching, first aid, logistics."],
      ["Hours or days served", "The figure colleges ask for most often."],
      ["Dates", "One day, or a from-and-to period."],
      ["Organisation and signatory", "Add the registration number if you are a registered NGO."],
      ["QR code and code number", "Opens your organisation’s record of the certificate."],
    ],
    wording: [
      { text: "Presented to [name] with thanks for volunteering [hours] hours at [event], organised by [organisation] on [date], as part of the [team] team." },
      { text: "This is to certify that [name] volunteered with [organisation] from [start date] to [end date] and contributed [hours] hours to [programme]." },
    ],
    sheet: [["Name", "Event", "Hours", "Date"], ["Zoya Sheikh", "Community Health Camp", "8", "10 January 2027"], ["Rohan Das", "Community Health Camp", "6", "10 January 2027"]],
    care: { title: "Keep the hours honest", body: <p>Keep a simple sign-in sheet and copy the hours from it. If a college calls to check, your record and the certificate should agree. Do not print NSS, NCC or a government body’s logo unless the activity was run under it.</p> },
    faqs: [
      { question: "Is there a discount for NGOs?", answer: `There is no separate NGO price. Every organisation gets ${FREE_CERTIFICATES} free certificates a year, which covers many volunteer events.` },
      { question: "Can hours be shown on the verification page?", answer: "Yes. During review you choose which columns are public. Other columns stay off the page." },
      { question: "Can I thank donors with the same tool?", answer: "Yes, with an appreciation design. It is a thank-you, not a donation receipt for tax." },
    ],
    related: ["workshop-certificate-template", "participation-certificate-template-hindi", "employee-appreciation-certificate-format"],
  },
  {
    slug: "employee-appreciation-certificate-format", label: "Employee awards",
    heading: "Employee appreciation certificate format",
    title: "Employee Appreciation Certificate Format and Wording | Qertiva",
    description: "Formats for employee of the month, long service and leadership certificates. Wording HR teams can adapt, four designs and a QR code on each certificate.",
    intro: <p>Recognition works when it is specific. “For outstanding performance” could be about anyone. These formats leave room for the reason, and cover the three awards HR teams give most: employee of the month, long service and leadership.</p>,
    designs: ["corporate-employee", "corporate-service", "corporate-leadership", "appreciation"],
    parts: [
      ["Employee’s full name", "Use the name they go by at work if they prefer it."],
      ["Award", "Employee of the Month, Long Service Award, Leadership Award."],
      ["Reason", "One specific line: the project, the customer, the years."],
      ["Period", "“December 2026”, or “2016 to 2026” for long service."],
      ["Team or role", "Useful in a large company."],
      ["Signatory", "Someone the employee knows, with their designation."],
      ["QR code and code number", "Lets the employee use the award outside the company too."],
    ],
    wording: [
      { text: "Awarded to [name], [team], Employee of the Month for [month and year], for [specific reason]." },
      { text: "Presented to [name] in recognition of [number] years of service with [company], from [year] to [year], with our thanks." },
    ],
    sheet: [["Name", "Award", "Reason", "Date"], ["Farhan Ali", "Employee of the Month", "Cleared the festival season support queue", "31 December 2026"], ["Suresh Kumar", "Long Service Award", "10 years of dedicated service", "31 December 2026"]],
    care: { title: "Think about what a scan shows", body: <p>The verification page is public to anyone with the code. It shows the name, issuer, issue date, code number and status. Keep internal details, such as ratings or salary bands, out of the columns you publish.</p> },
    faqs: [
      { question: "Can we use our own company design?", answer: "Yes. Upload your artwork as an image and place the name, reason, date and QR code on it." },
      { question: "Does it work for just one award a month?", answer: "Yes. Type the details by hand each month and download the PDF." },
      { question: "Can HR print a full set for an event?", answer: "Yes. Download the batch as PDFs, or use Print Desk to prepare files for a printing press." },
    ],
    related: ["internship-certificate-format", "training-completion-certificate-format-india", "volunteer-certificate-format"],
  },
  {
    slug: "tailoring-course-certificate-format", label: "Tailoring and skill courses",
    heading: "Tailoring course certificate format",
    title: "Tailoring Course Certificate Format and Wording | Qertiva",
    description: "A tailoring and stitching course certificate format. Fields, sample wording and designs for skill centres, with a QR code on each.",
    intro: <>
      <p>Skill centres teach tailoring, wiring, repair and farming to people who often use the certificate to get a first job or a loan. This format names the skill and the training hours clearly.</p>
      {isSignedOff("hi") && <p lang="hi">सिलाई, बिजली और अन्य कौशल प्रशिक्षण केंद्रों के लिए हिंदी और अंग्रेज़ी में प्रमाणपत्र।</p>}
    </>,
    designs: ["skills-trade", "skills-agriculture", ...when("hi", "skills-hindi"), ...when("mr", "skills-marathi")],
    parts: [
      ["Trainee’s full name", "Match the name on their Aadhaar or bank record, but never print the Aadhaar number."],
      ["Course", "“Tailoring and Garment Making”, not just “Tailoring”."],
      ["Skills covered", "Measurement, cutting, stitching, machine care."],
      ["Duration", "Months and total hours."],
      ["Centre", "Name, village or town, and district."],
      ["QR code and code number", "A shop owner can check it with a phone."],
    ],
    wording: [
      ...when("hi", { text: "यह प्रमाणित किया जाता है कि [नाम] ने [केंद्र], [ज़िला] से [अवधि] का सिलाई एवं परिधान निर्माण प्रशिक्षण सफलतापूर्वक पूरा किया है।", lang: "hi" }),
      { text: "This is to certify that [name] has completed [number] months ([hours] hours) of training in Tailoring and Garment Making at [centre], [district]." },
    ],
    sheet: [["Name", "Course", "Duration", "Date"], ["Seema Yadav", "Tailoring and Garment Making", "3 months", "12 January 2027"], ["Deepak Chauhan", "Electrical Wiring", "6 months", "12 January 2027"]],
    care: { title: "Your certificate and a government scheme certificate", body: <p>Training under a government skill scheme has its own assessment and its own certificate, issued by the body named in that scheme. Your centre’s certificate records your training. It does not replace that one, so do not use a scheme’s name or logo on it without authorisation.</p> },
    faqs: [
      ...when("hi", { question: "Can one sheet have Hindi and English rows?", answer: "Yes. Each certificate prints in the script used in its row." }),
      { question: "Our centre has a slow connection. Will it work?", answer: "You need a connection to issue the certificates. Once you have downloaded the PDFs, you can print or share them without one." },
      { question: "Can I print these at a local shop?", answer: "Yes. Take the PDF on a pen drive or phone and print it on A4. Scan one printed copy first." },
    ],
    related: ["beauty-course-certificate-template", "training-completion-certificate-format-india", "participation-certificate-template-hindi"],
  },
];

const hub = { name: "Certificate templates", path: base };
const pathOf = (slug: string) => `${base}/${slug}`;

function body(page: CertificatePage) {
  return <>
    <Intro mark="Certificate templates" title={page.heading} actions={<StartButton href={designSignupPath(page.designs[0])}>Make it free</StartButton>}>{page.intro}</Intro>
    <Block title="Designs you can use" wide>
      <Samples ids={page.designs} />
      <p className="text-sm text-muted-foreground">Names and issuers are examples. The QR code on each sample is real: scan it to open the verification page.</p>
    </Block>
    <Block title="What to put on it"><Table caption={`What to put on it: ${page.heading}`} head={["Part", "What to write"]} rows={page.parts} /></Block>
    <Block title="Wording to copy">
      <p className="text-muted-foreground">Replace the parts in square brackets.</p>
      {page.wording.map(({ text, lang }) => <Wording key={text} lang={lang}>{text}</Wording>)}
    </Block>
    <Block title="A sheet that fills the whole batch">
      <p>Put headings in the first row and one person in each row after it. Save it as CSV or Excel.</p>
      <Table caption="Example sheet" head={page.sheet[0]} rows={page.sheet.slice(1)} />
      <p><a href="/help/csv-format" className="landing-text-link !text-base underline underline-offset-4">How to prepare the sheet</a></p>
    </Block>
    <Block title={page.care.title}>{page.care.body}</Block>
    <Faqs faqs={page.faqs} />
    <Related title="Related formats" links={page.related.map((slug) => pages.find((item) => item.slug === slug)!).filter(({ draft }) => !draft).map(({ slug, heading }) => ({ path: pathOf(slug), label: heading }))} />
    <Generator design={page.designs[0]} />
  </>;
}

export const certificatePages: SitePage[] = [
  {
    path: base,
    title: "Certificate Templates and Formats for India | Qertiva",
    description: "Certificate formats for coaching, computer, beauty and skill courses, internships, workshops, volunteers and employees, with wording and QR codes.",
    crumbs: [hub],
    body: <>
      <Intro mark="Certificate templates" title="Certificate templates and formats" actions={<StartButton />}>
        <p>Pick the certificate you need to issue. Each page has designs, wording to copy, the details to include, and a sheet layout for a whole batch.</p>
      </Intro>
      <section className="page-width">
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {pages.filter(({ draft }) => !draft).map(({ slug, label, heading, designs }, index) => (
            <li key={slug} className="overflow-hidden rounded-2xl border bg-card">
              <a href={pathOf(slug)} className="group block">
                <img src={`/samples/${designs[0]}.jpg`} width={1200} height={848} alt="" loading={index > 2 ? "lazy" : "eager"} className="h-auto w-full" />
                <span className="block px-5 py-4"><span className="block text-sm text-muted-foreground">{label}</span><strong className="group-hover:underline">{heading}</strong></span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <Generator />
    </>,
  },
  ...pages.map((page): SitePage => ({
    path: pathOf(page.slug), title: page.title, description: page.description, faqs: page.faqs, draft: page.draft,
    image: `/samples/${page.designs[0]}.jpg`, crumbs: [hub, { name: page.heading, path: pathOf(page.slug) }], body: body(page),
  })),
];
