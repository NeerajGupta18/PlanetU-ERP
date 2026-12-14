/**
 * "How to use" guide: short steps for the everyday tasks of each role. Each guide names the page it starts on (the
 * same words as the menu) and links there. `who` says which users see it: a login role ('admin', 'employee',
 * 'student', 'parent', 'super_admin'), 'teaching' (staff who teach), or an office area from a staff role
 * ('area:fees', 'area:library', ...). `module` hides a guide when the institute has that module switched off.
 */
export const HELP = [
  /* ---------------- everyone ---------------- */
  {
    id: 'find', who: ['admin', 'employee', 'student', 'parent', 'super_admin'], title: 'Find any page quickly',
    steps: [
      'Press Ctrl + K (Cmd + K on a Mac), or tap the search button at the top.',
      'Type a few letters of what you want, such as "fees" or "leave".',
      'Press Enter or tap the result to open it.',
      'On a phone, the bar at the bottom has your most used pages. "Menu" opens everything else.',
    ],
  },
  {
    id: 'bell', who: ['admin', 'employee', 'student', 'parent'], title: 'See what is new (the bell)',
    steps: [
      'The red number on the bell shows messages you have not read.',
      'Open the bell to see them: leave decisions, absences, fee reminders, new work and more.',
      'Tap a message to go to the page it is about. "Mark all read" clears the number.',
    ],
  },

  {
    id: 'install', who: ['admin', 'employee', 'student', 'parent', 'super_admin'], title: 'Install the app on your device', to: '/install',
    steps: [
      'Open the "Get the app" page. Your device is marked, and its steps are open.',
      'Android: download the app and open the file. Android asks once to allow it.',
      'iPhone or iPad: tap the Share button, choose Add to Home Screen, tap Add.',
      'Computer: use the install icon in the address bar. In Safari on a Mac, choose File, then Add to Dock.',
      'Once installed, open PlanetU from its icon. You stay signed in until your session ends.',
    ],
  },

  /* ---------------- institute admin and principal ---------------- */
  {
    id: 'admin-dashboard', who: ['admin', 'area:dashboard'], title: 'Read the dashboard', to: '/admin/dashboard',
    steps: [
      'The Year Journey at the top shows the academic year with today marked, and each stage with its status, one number and its next step.',
      'Institute Pulse is a score from 0 to 100. Tap "How is this worked out?" to see its parts.',
      'Tap any card to open the page behind it. The card and the page show the same figure.',
      '"Needs your attention" lists what is waiting, most urgent first. "Updated" shows when the figures were read, and Refresh reads them again.',
    ],
  },
  {
    id: 'approvals', who: ['admin', 'area:approvals'], title: 'Approve leave, certificates and applications', to: '/admin/approvals',
    steps: [
      'Open Approvals in the menu. The red number shows how many are waiting.',
      'Leave requests can be approved or rejected right there. Add a remark if you reject.',
      'Certificates, applications and grievances open on their own pages when you tap them.',
    ],
  },
  {
    id: 'setup', who: ['admin'], title: 'Set up your institute (first day)', to: '/admin/setup',
    steps: [
      'Open "Set up your institute" (under Settings). The bar at the top shows how far you are. Your work is saved at every step.',
      'Go through the five steps: your college (details, logo, academic year), what you run (junior or degree, exam body, aided or unaided), classes with subject groups and seats (the Pune template fills these), fee plans, and people (import students and staff, then send logins).',
      'To import, download the Template, fill it in Excel or Google Sheets, save it as CSV and upload it. "Check before import" shows each bad row and how to fix it. Nothing is saved until you confirm.',
      'Want to try things first? Turn on Sample data: it adds one made-up class you can remove later with one click.',
      'When every step is done, choose "Build the timetable". Teachers then see their lectures each day.',
    ],
  },
  {
    id: 'admissions', who: ['admin', 'area:admissions'], title: 'Take a student from enquiry to enrolled', module: 'admissions', to: '/admin/admissions',
    steps: [
      'Open Admissions. The board has one column per step, from Enquiry to Enrolled.',
      'Choose "Add enquiry" when someone calls or visits. Then "Send form link" so they apply from their phone, or "Fill in at desk".',
      'Open the application, choose "Check documents", then Accept, Waitlist or Reject.',
      'For an accepted applicant choose "Take fee and enrol". Pick the fee plan and the enrolment fee. This creates the student, their login and ID card, and invites the parent.',
      'The public application link at the top can go on your website or posters.',
    ],
  },
  {
    id: 'cap-list', who: ['admin', 'area:admissions'], title: 'Admit students from the CAP allotment list (11th)', module: 'admissions', to: '/admin/admissions',
    steps: [
      'Download your college\'s allotment list from the state admission portal and save it as CSV (in Excel: File, Save As, CSV).',
      'In Admissions choose "CAP or quota list". Pick the class (for example XI Science, Aided) and the route, then the file.',
      'Choose "Check the list". Every row shows Ready or the exact problem. Nothing is saved yet.',
      'Choose "Add students and send links". Each student gets their form link by email; send it on WhatsApp too from the same screen.',
      'Students finish on their phone: details, 10th marks, subject group choices, photo and documents. Then check documents and accept as usual.',
      'Remember to confirm each admission on the government portal as well.',
    ],
  },
  {
    id: 'exam-forms', who: ['admin', 'area:exams'], title: 'Collect exam forms and exam fees', module: 'exams', to: '/admin/exam-forms',
    steps: [
      'Open Exam cell, then Exam forms, and choose "Open exam forms". Give the exam a name, tick the classes, and choose who runs the exam: HSC Board, the university, or the college.',
      'Set the dates and the exam fee (and a late fee if you want one). Set the minimum attendance and whether other fees must be paid first.',
      'Students fill the form on their phone from "Exam form". Or choose "Fill for the whole class": everyone eligible gets a form, and anyone not eligible is listed with the reason.',
      'The exam fee goes into each student\'s fees, so it is paid at the fee counter or online. Then choose "Approve" for the forms that are paid.',
      'HSC Board or university exam: choose "Download the list" and upload it on their portal. The board or university gives the hall tickets.',
      'College exam: approved students get a seat number. Choose "Print hall tickets" (two per A4 sheet). Each has a QR code that shows whether it is real.',
    ],
  },
  {
    id: 'exam-form-student', who: ['student', 'parent'], title: 'Fill the exam form and get the hall ticket', module: 'exams', to: '/student/exam-forms',
    steps: [
      'Open "Exam form". Tick your subjects and choose "Submit exam form".',
      'If it says you cannot fill it yet, the reason is shown (attendance or fees due). Speak to the exam cell.',
      'Pay the exam fee on the Fees page or at the fee counter. The exam cell approves your form after that.',
      'For college exams, "Download hall ticket" appears once the form is approved.',
    ],
  },
  {
    id: 'category-rules', who: ['admin', 'area:fees'], title: 'Freeship, scholarships and category concessions', module: 'fees', to: '/admin/fees?tab=rules',
    steps: [
      'Open Fees, then Category rules. Add one rule per category and fee head, for example SC, Tuition, 100%, the government pays, "Post-matric freeship (MahaDBT)".',
      'For the college\'s own concessions choose "The college lets it off", for example EWS, every head, 50%.',
      'Rules apply when a fee plan is charged to a student, so make the rules before you charge the plan. The student\'s category comes from their admission form, or set it on their record.',
      'The government\'s part shows under Government share. When the MahaDBT transfer arrives, tick the students and choose "Mark received" with the bank reference.',
    ],
  },
  {
    id: 'cancel-receipt', who: ['admin'], title: 'Cancel a receipt taken by mistake', module: 'fees', to: '/admin/fees?tab=payments',
    steps: [
      'Only the institute admin can cancel a receipt, so the person who took the money is never the one who cancels it.',
      'Open Fees, then All payments. Choose Cancel next to the receipt, say why, and say whether the money was returned.',
      'The money stops counting in every total and the charges are open again. The receipt stays in the cancelled register with the reason.',
      'Receipt numbers are never given out again. Aided and unaided sections each have their own series per academic year.',
    ],
  },
  {
    id: 'no-dues', who: ['admin', 'area:fees', 'student', 'parent'], title: 'Get a no-dues certificate', module: 'fees', to: '/admin/fees?tab=students',
    steps: [
      'When everything a student owes is paid, open their fees and choose "No-dues certificate". It opens as a PDF to print.',
      'Students and parents can download it themselves from their Fees page once all fees are paid.',
      'An amount still expected from the government is mentioned on it, but it is not the student\'s due.',
    ],
  },
  {
    id: 'seats-groups', who: ['admin', 'area:admissions'], title: 'Give subject groups by merit and watch the seats', module: 'admissions', to: '/admin/admissions',
    steps: [
      'In Admissions choose "Seats and groups". Each class shows seats admitted, accepted and left, and its subject groups.',
      'Choose "Allot groups" for a class. Highest merit first, each applicant gets the highest choice that still has a seat. Nobody who already has a group is moved.',
      'To change one student, open their application and pick the group. A full group cannot be picked.',
      'A class cannot enrol more students than its seats. Raise the seats in Set up your institute, step 3, if there is room.',
      'After enrolment, open the application and choose "Admission letter" to print it.',
    ],
  },
  {
    id: 'students', who: ['admin', 'area:students'], title: 'Look up a student', module: 'students', to: '/admin/students',
    steps: [
      'Open Students and type a name, roll number or ID in the search box.',
      'Choose View. The record shows attendance, fees due and the latest result at a glance.',
      'Tap the fees card to open that student\'s fee ledger, or the attendance card for reports.',
      'You can change the section, semester, phone or status, and download the ID card.',
    ],
  },
  {
    id: 'id-cards', who: ['admin', 'area:students'], title: 'Print student and staff ID cards', module: 'id_cards', to: '/admin/id-cards',
    steps: [
      'Open ID card desk. Choose the Students or Staff tab, and a class or department.',
      'Add any missing photos with "Add photo" (a clear passport-style JPG or PNG). Staff can also get a blood group.',
      'Choose the card shape once for the college: Horizontal (landscape) or Vertical (portrait, for a lanyard).',
      'Choose how you print: "PVC card printer" (front then back for each card) or an A4 sheet (10 horizontal or 9 vertical cards a page: a page of fronts, then a page of backs; print both sides on the long edge, laminate and cut).',
      'Tick people, or "Tick all", then "Print N cards". Each card gets a number and a QR code on the back that shows whether the card is in use.',
    ],
  },
  {
    id: 'id-card-reissue', who: ['admin', 'area:students'], title: 'Reissue a lost or damaged ID card', module: 'id_cards', to: '/admin/id-cards',
    steps: [
      'Find the person on the ID card desk and choose Reissue.',
      'Choose why (lost, damaged, details changed) and, for a student, a reissue fee if you charge one. The fee goes into their fees.',
      'The new card prints with the next number. The old card now shows "not valid" when its QR code is scanned.',
      'Card register lists every card ever printed, why and by whom. Use the cancel button when a student leaves.',
    ],
  },
  {
    id: 'marathi', who: ['student', 'parent'], title: 'See the app in Marathi', to: '/student/fees',
    steps: [
      'Tap the "मराठी" button at the top of the screen.',
      'The menu, home buttons, fees and exam form switch to Marathi. Some messages from the office stay in English.',
      'Tap "English" to switch back. The choice stays on this phone.',
    ],
  },
  {
    id: 'staff-roles', who: ['admin'], title: 'Give office staff their roles', to: '/admin/staff-roles',
    steps: [
      'Open Staff roles (under Settings, then Staff).',
      'Choose the employee and the role, for example Accountant or Librarian. A head of department also needs a department.',
      'They sign in with their normal employee login and see only the pages of their role.',
    ],
  },
  {
    id: 'notices', who: ['admin', 'area:notices'], title: 'Post a notice', module: 'notices', to: '/admin/notices',
    steps: [
      'Open Notices and choose "New notice".',
      'Write the title and message, choose who should see it (everyone, students or staff) and the date.',
      'Mark it Important to show it in red, or tick "Pin to the top" to keep it first.',
    ],
  },
  {
    id: 'reports', who: ['admin', 'area:reports'], title: 'Download a report', to: '/admin/reports',
    steps: [
      'Open Reports & Exports.',
      'Pick a report, for example attendance below 75% or outstanding fees.',
      'Set the filters, then download it as Excel, CSV or PDF.',
    ],
  },

  /* ---------------- fees (admin and accountant) ---------------- */
  {
    id: 'record-payment', who: ['admin', 'area:fees'], title: 'Record a fee payment', module: 'fees', to: '/admin/fees?tab=students',
    steps: [
      'Open Fees & Payments and choose "Record a payment".',
      'Type the student\'s name or ID and pick them from the list.',
      'Choose "Record payment", check the amount, pick the method (cash, UPI, card, cheque) and save.',
      'The money is applied to the oldest dues first. A receipt is made at once and the student can download it.',
    ],
  },
  {
    id: 'fee-dues', who: ['admin', 'area:fees'], title: 'Remind parents about overdue fees', module: 'fees', to: '/admin/fees?tab=remind',
    steps: [
      'Open Fees & Payments, then the Remind tab. Overdue students are listed, with a message ready for each.',
      'Tap WhatsApp to open it with the message filled in, or "Send in app" to put it in the student\'s and parent\'s notifications.',
      'To charge a late fee, choose "Add a late fee", check the amount and confirm. It is added once to each overdue charge.',
    ],
  },
  {
    id: 'day-end', who: ['admin', 'area:fees'], title: 'Close the day (day-end summary)', module: 'fees', to: '/admin/fees?tab=dayend',
    steps: [
      'Open the Day-end tab. It shows today\'s money by method (cash, UPI, card, cheque) and by who took it, with every receipt.',
      'Count the cash against the cash total, then Print or Download PDF and file it.',
    ],
  },
  {
    id: 'fee-structure', who: ['admin', 'area:fees'], title: 'Set up fees for a course', module: 'fees', to: '/admin/fees?tab=structures',
    steps: [
      'Open the Fee structures tab and choose "New structure".',
      'Pick the course and year, then add each charge with its amount and due date.',
      'Then assign it, which charges every student of that course.',
    ],
  },
  {
    id: 'online-check', who: ['admin', 'area:fees'], title: 'Check an online payment', module: 'fees', to: '/admin/fees?tab=online',
    steps: [
      'Open the Online payments tab. Payments that need checking are listed first.',
      'Compare with the bank or gateway statement, then settle it so the student\'s ledger is updated.',
    ],
  },
  {
    id: 'payroll', who: ['admin', 'area:payroll'], title: 'Run the monthly payroll', module: 'payroll', to: '/admin/payroll',
    steps: [
      'Open Payroll and make sure every employee has a salary set.',
      'Choose "Run payroll" for the month. Unpaid leave is taken off automatically.',
      'Check the draft, then Finalise. Staff can then download their payslips.',
    ],
  },

  /* ---------------- head of department ---------------- */
  {
    id: 'hod-leave', who: ['hod'], title: 'Decide leave for your department', module: 'leave', to: '/admin/leave',
    steps: [
      'Open Department leave. The Waiting tab shows requests from your department.',
      'Check the dates and reason, then Approve or Reject (add a remark if you reject).',
      'The Balances tab shows how much leave each person has left.',
    ],
  },
  {
    id: 'hod-att', who: ['hod'], title: 'Check your department\'s attendance', module: 'attendance', to: '/admin/attendance',
    steps: [
      'Your home page shows the department\'s attendance this week and students below 75%.',
      'Open Department attendance to see each class and lecture.',
    ],
  },

  /* ---------------- other office desks ---------------- */
  {
    id: 'library', who: ['admin', 'area:library'], title: 'Issue and return a book', module: 'library', to: '/admin/library',
    steps: [
      'Open Library and choose "Issue a book".',
      'Search the book, then the student or staff member, check the due date and save.',
      'To take a book back, open the "On loan" tab and choose Return. Overdue books are shown first, with any fine.',
    ],
  },
  {
    id: 'visitors', who: ['admin', 'area:visitors'], title: 'Check a visitor in and out', module: 'visitors', to: '/admin/visitors',
    steps: [
      'Open Visitors and choose "Add visitor". Fill in the name, phone, purpose and who they are meeting.',
      'Leave "Arrived now" ticked if they are at the gate and choose Check in. The visitor pass prints.',
      'When they leave, find them under "At the gate" and choose "Check out".',
      'Staff can pre-register their guests, who then show as "Expected" at the gate.',
    ],
  },
  {
    id: 'hostel', who: ['admin', 'area:hostel'], title: 'Give a student a hostel room', module: 'hostel', to: '/admin/hostel',
    steps: [
      'Open Hostel and choose "Allot a room".',
      'Pick the student and a room with a free bed. Move or Vacate them later from the residents list.',
    ],
  },
  {
    id: 'transport', who: ['admin', 'area:transport'], title: 'Add a student to a bus route', module: 'transport', to: '/admin/transport',
    steps: [
      'Open Transport and choose "Add a rider".',
      'Pick the student, the route and their stop. Use "Change stop" or "End" when things change.',
    ],
  },
  {
    id: 'placement', who: ['admin', 'area:placement'], title: 'Run a placement drive', module: 'placement', to: '/admin/placement',
    steps: [
      'Add the company, then a drive with the date, package and who can apply.',
      'Open the drive to the students. Shortlist and select applicants as the drive goes on.',
    ],
  },
  {
    id: 'certificates', who: ['admin', 'area:certificates'], title: 'Issue a certificate', module: 'certificates', to: '/admin/certificates',
    steps: [
      'Open Certificates. Requests from students are listed as waiting.',
      'Check the details and choose Issue. The student can then download it.',
    ],
  },
  {
    id: 'exam-cell', who: ['admin', 'area:exams'], title: 'Publish exam results', module: 'exams', to: '/admin/exams',
    steps: [
      'Open Exams and results and the exam. The step bar says what is next.',
      'Each paper shows a progress bar of marks entered. Remind the teacher if one is still pending.',
      '"Before you publish" lists the checks. When every student has a mark or Absent in every paper, choose "Publish results". Students and parents then see the results and report cards.',
      'Then choose "Print report cards". They carry your institute\'s logo.',
    ],
  },

  {
    id: 'assistants', who: ['admin', 'area:dashboard', 'area:fees', 'area:students', 'area:attendance', 'area:admissions'], title: 'Use the AI assistants', to: '/admin/assistants',
    steps: [
      'Open Assistants. Each tab is one assistant your role can use: Ask PlanetU, Attendance watch, Fee follow-up, Admissions helper, Setup fixer.',
      'An assistant only prepares work: an answer with the figures it used, a reminder, a parent note, a reply or a cleaned sheet.',
      'Anything that would change data or send a message waits in the Approvals tab. Open it, check it, then approve or reject.',
      'Payments, marks and admission decisions always stay with your staff. If the page says "Not connected", the rest of the app works as usual.',
    ],
  },

  /* ---------------- teaching staff ---------------- */
  {
    id: 'mark', who: ['teaching'], title: 'Mark attendance', module: 'attendance', to: '/employee/attendance',
    steps: [
      'Open Mark attendance. In a college or university it lists only the lectures assigned to you today; in a school, the class teacher sees the class register for the day.',
      'Tap "Mark attendance" (your next lecture is at the top of your home screen). Tap only the few who are absent (A) or late (L).',
      'Choose "Review and submit": everyone you did not tap is marked present. Check the names, then "Submit attendance". Students and parents of absent students are told at once.',
      'After submitting, the button takes you straight to your next lecture.',
      'In a college or university you can also start a QR check-in: choose how long it stays open, show the QR on the projector, and students scan it inside the app. Schools do not use this.',
    ],
  },
  {
    id: 'watch', who: ['teaching'], title: 'Attendance watch (class teachers)', module: 'attendance', to: '/employee/assistants',
    steps: [
      'If you are a class teacher, open Attendance watch. It lists your students absent on each of their last three days, or below or close to 75% this term.',
      'Choose the language and "Draft a note". The app fills in each child\'s name and attendance itself.',
      'Open Approvals, read the first note exactly as it will go out, then "Send". Parents see it in the app, and a WhatsApp message is ready for each one.',
    ],
  },
  {
    id: 'grade', who: ['teaching'], title: 'Set and grade an assignment', module: 'assignments', to: '/employee/assignments',
    steps: [
      'Open Coursework, then "New assignment". Pick the class and subject, the due date and the marks, then "Save and publish".',
      'When students hand in, open the assignment and grade each answer. You can also send one back to redo.',
    ],
  },
  {
    id: 'marks', who: ['teaching'], title: 'Enter exam marks', module: 'exams', to: '/employee/exams',
    steps: [
      'Open Exam marks. Papers waiting for your marks are at the top.',
      'Enter each student\'s marks (or tick Absent) and save as you go.',
      'Choose "Submit marks" when the paper is complete.',
    ],
  },

  /* ---------------- every employee ---------------- */
  {
    id: 'apply-leave', who: ['employee'], title: 'Apply for leave', module: 'leave', to: '/employee/leave',
    steps: [
      'Open Leave (My leave). Your balance for each type is shown at the top.',
      'Choose "Apply for leave", pick the type and dates (or a half day) and give a reason.',
      'You are told in the app when it is approved or rejected.',
    ],
  },
  {
    id: 'payslip', who: ['employee'], title: 'Download a payslip', module: 'payroll', to: '/employee/payslips',
    steps: ['Open My payslips and choose the month. Payslips appear once the office finalises the payroll.'],
  },

  /* ---------------- students ---------------- */
  {
    id: 'student-home', who: ['student'], title: 'Your home page', to: '/student/dashboard',
    steps: [
      'The cards show your next class, days until your next exam, fees due and paid, latest result, work due this week and notices.',
      'The Attendance card shows your overall figure and each subject, and how many classes you can still miss or must attend to reach the minimum.',
      'Move the What-if slider to see what your attendance becomes if you miss more classes. It changes nothing.',
      '"To do" lists what to do next, most urgent first.',
    ],
  },
  {
    id: 'hand-in', who: ['student'], title: 'Hand in an assignment', module: 'assignments', to: '/student/assignments',
    steps: [
      'Open Coursework. Work you still have to hand in says "To do".',
      'Choose "Open and hand in", write your answer or attach a file, and submit.',
      'Your marks and the teacher\'s comments appear there once it is graded.',
    ],
  },
  {
    id: 'student-att', who: ['student'], title: 'Check your attendance', module: 'attendance', to: '/student/attendance',
    steps: [
      'Open Attendance to see each subject. Red means below 75%, amber means close to it.',
      'If your teacher starts a QR check-in, open Scan in the PlanetU app, tap Scan QR code and point the camera at the projector. You will see "Attendance marked successfully". The code changes every few seconds, so a photo will not work.',
    ],
  },
  {
    id: 'student-fees', who: ['student', 'parent'], title: 'Pay fees and get receipts', module: 'fees', to: '/student/fees',
    steps: [
      'Open Fees to see each charge, its due date and what is paid.',
      'If online payment is on, choose "Pay online". Otherwise pay at the fee counter.',
      'Every payment has a receipt you can download under "Payments & receipts".',
    ],
  },
  {
    id: 'results', who: ['student', 'parent'], title: 'See exam results', module: 'exams', to: '/student/results',
    steps: ['Open Results once the institute publishes them. You can download the report card from there.'],
  },
  {
    id: 'certificate-request', who: ['student'], title: 'Ask for a certificate', module: 'certificates', to: '/student/certificates',
    steps: ['Open Certificates and choose Request next to the one you need (for example bonafide).', 'Say what it is needed for and choose "Send request". Download it here once the office issues it.'],
  },

  /* ---------------- parents ---------------- */
  {
    id: 'parent-home', who: ['parent'], title: 'My child today', to: '/parent/home',
    steps: [
      'Home shows your child\'s day: each class today with Present, Absent or Late once the teacher submits the register, fees due, attendance, the latest result and new notices.',
      'The orange button at the top is the one thing to do next, for example "Pay ₹2,500" or "Read the new notice".',
      'To pay, tap Pay, check the amount and pay by UPI, card or netbanking. The receipt appears straight away. If online payment is off, pay at the fee counter.',
      'If you have more than one child linked, tap their name above the page to switch.',
      'The Attendance card has a What-if slider: move it to see what attendance becomes if your child misses more classes. It changes nothing.',
    ],
  },

  /* ---------------- platform owner ---------------- */
  {
    id: 'platform', who: ['super_admin'], title: 'Look after the institutes', to: '/super-admin/dashboard',
    steps: [
      'The dashboard opens with the figures across every institute, in counts only, and the Client health board: one row per institute with a green, amber or red flag and the reason.',
      'Red means suspended, an overdue invoice or two weeks with no activity. Amber means a quiet week, setup stuck, a check-in due or close to the assistant limit. The dashboard also shows money received and demo requests.',
      'Open Institutes. The Setup column shows how far each new client is in its five setup steps, and when its 30, 60 or 90-day check-in is due.',
      'Help the one furthest behind first. Open Billing for plans, invoices and payments, and Demo requests for people who asked for a demo.',
    ],
  },
  {
    id: 'add-institute', who: ['super_admin'], title: 'Add a new institute', to: '/super-admin/institutes',
    steps: [
      'Open Institutes and choose "Add institute". Pick the type (school, college, university) to preset the modules.',
      'Enter the admin\'s name and email. They get a link to set their password. Their dashboard then shows the setup steps to do.',
    ],
  },
];

/** The guides for this user: by login role, teaching, staff areas and switched-on modules. */
export function guidesFor(user, office, hasModule) {
  const tags = new Set([user.role]);
  if (user.role === 'employee' && office?.teaching !== false) tags.add('teaching');
  for (const [area, g] of Object.entries(office?.areas || {})) {
    if (g.scope === 'all') tags.add(`area:${area}`);
    else tags.add('hod');
  }
  if (office?.reportGroups?.length) tags.add('area:reports');
  const GENERAL = ['find', 'bell'];
  const list = HELP.filter((h) => h.who.some((w) => tags.has(w)) && (!h.module || hasModule(h.module)));
  // The guides for this person's own work first, the general ones (search, the bell) last
  return [...list.filter((h) => !GENERAL.includes(h.id)), ...list.filter((h) => GENERAL.includes(h.id))];
}
