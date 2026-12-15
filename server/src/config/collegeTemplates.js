/**
 * Ready-made class structures for Maharashtra colleges, so a new college starts from what it already runs
 * instead of typing every class and subject. The college then only edits seats (and, in step 4, fees).
 *
 * Junior college (XI and XII, HSC Board): the three streams with the compulsory subjects and the usual
 * optional subject groups. Bifocal subjects (Computer Science, Electronics) and Information Technology are
 * self-financed courses with their own limited seats in most Pune colleges, so they carry a seat limit here.
 * Seat numbers and group lists are starting points the college edits; nothing here is a government rule.
 *
 * Degree college: the common three-year programmes. Their subject choices differ too much between colleges
 * to guess, so they start without groups.
 */

export const LEVELS = ['junior', 'degree'];
export const SECTIONS = ['aided', 'unaided'];
export const EXAM_BODIES = {
  junior: ['hsc_board'],
  degree: ['affiliated', 'autonomous'],
};
export const EXAM_BODY_LABEL = {
  hsc_board: 'Maharashtra HSC Board',
  affiliated: 'Affiliated university (for example SPPU)',
  autonomous: 'Autonomous (we run our own exams)',
};
export const SECTION_LABEL = { aided: 'Aided', unaided: 'Unaided' };

const LANGS = ['Marathi', 'Hindi', 'Sanskrit', 'German', 'French'];

export const JUNIOR_STREAMS = {
  science: {
    name: 'Science', short: 'SCI',
    compulsory: ['English', 'Physics', 'Chemistry', 'Environment Education and Water Security', 'Health and Physical Education'],
    languages: LANGS,
    groups: [
      { name: 'Maths and Biology', subjects: ['Mathematics and Statistics', 'Biology'], kind: 'general' },
      { name: 'Maths and Information Technology', subjects: ['Mathematics and Statistics', 'Information Technology'], kind: 'self_financed', seats: 60 },
      { name: 'Maths and Computer Science (bifocal)', subjects: ['Mathematics and Statistics', 'Computer Science I and II'], kind: 'bifocal', seats: 50 },
      { name: 'Maths and Electronics (bifocal)', subjects: ['Mathematics and Statistics', 'Electronics I and II'], kind: 'bifocal', seats: 50 },
    ],
  },
  commerce: {
    name: 'Commerce', short: 'COM',
    compulsory: ['English', 'Book Keeping and Accountancy', 'Economics', 'Organisation of Commerce and Management', 'Environment Education and Water Security', 'Health and Physical Education'],
    languages: LANGS,
    groups: [
      { name: 'Mathematics and Statistics', subjects: ['Mathematics and Statistics'], kind: 'general' },
      { name: 'Secretarial Practice', subjects: ['Secretarial Practice'], kind: 'general' },
      { name: 'Information Technology', subjects: ['Information Technology'], kind: 'self_financed', seats: 60 },
    ],
  },
  arts: {
    name: 'Arts', short: 'ART',
    compulsory: ['English', 'History', 'Geography', 'Economics', 'Environment Education and Water Security', 'Health and Physical Education'],
    languages: LANGS,
    groups: [
      { name: 'Psychology', subjects: ['Psychology'], kind: 'general' },
      { name: 'Political Science', subjects: ['Political Science'], kind: 'general' },
      { name: 'Sociology', subjects: ['Sociology'], kind: 'general' },
      { name: 'Information Technology', subjects: ['Information Technology'], kind: 'self_financed', seats: 60 },
    ],
  },
};
export const JUNIOR_STANDARDS = [{ key: 'XI', name: 'XI' }, { key: 'XII', name: 'XII' }];

export const DEGREE_PROGRAMMES = {
  bcom: { name: 'B.Com', full: 'Bachelor of Commerce', short: 'BCOM' },
  bsc: { name: 'B.Sc', full: 'Bachelor of Science', short: 'BSC' },
  ba: { name: 'B.A.', full: 'Bachelor of Arts', short: 'BA' },
  bca: { name: 'BCA', full: 'Bachelor of Computer Applications', short: 'BCA', unaidedOnly: true },
  bba: { name: 'BBA', full: 'Bachelor of Business Administration', short: 'BBA', unaidedOnly: true },
  mcom: { name: 'M.Com', full: 'Master of Commerce', short: 'MCOM', years: 'pg', seats: 60 },
  dbfi: { name: 'DBFI', full: 'Diploma in Banking, Finance and Insurance', short: 'DBFI', years: 'one', seats: 60, unaidedOnly: true },
  // Health sciences, used by ready-made profiles of medical universities (for example Pravara). They are not offered in
  // the general setup list (`presetOnly`), and each runs for its own number of years with its own year names.
  mbbs: { name: 'MBBS', full: 'Bachelor of Medicine and Bachelor of Surgery', short: 'MBBS', years: 'mbbs', seats: 200, unaidedOnly: true, presetOnly: true },
  bds: { name: 'BDS', full: 'Bachelor of Dental Surgery', short: 'BDS', years: 'four', seats: 100, unaidedOnly: true, presetOnly: true },
  bpt: { name: 'B.P.Th.', full: 'Bachelor of Physiotherapy', short: 'BPT', years: 'four', seats: 100, unaidedOnly: true, presetOnly: true },
  bscn: { name: 'B.Sc. Nursing', full: 'Bachelor of Science in Nursing', short: 'BSCN', years: 'four', seats: 100, unaidedOnly: true, presetOnly: true },
  bpharm: { name: 'B.Pharm', full: 'Bachelor of Pharmacy', short: 'BPHARM', years: 'four', seats: 100, unaidedOnly: true, presetOnly: true },
  bams: { name: 'BAMS', full: 'Bachelor of Ayurvedic Medicine and Surgery', short: 'BAMS', years: 'prof3', seats: 100, unaidedOnly: true, presetOnly: true },
};
export const DEGREE_YEARS = [{ key: 'FY', name: 'FY' }, { key: 'SY', name: 'SY' }, { key: 'TY', name: 'TY' }];
// Two-year postgraduate courses (M.Com: FY and SY, as Pune colleges name them) and one-year diplomas
export const PG_YEARS = [{ key: 'FY', name: 'FY' }, { key: 'SY', name: 'SY' }];
export const ONE_YEAR = [{ key: '', name: '' }];
// Health sciences: four-year courses (First to Final Year), MBBS phases (NMC) and BAMS professional years (NCISM)
export const FOUR_YEARS = [{ key: 'I', name: 'First Year' }, { key: 'II', name: 'Second Year' }, { key: 'III', name: 'Third Year' }, { key: 'IV', name: 'Final Year' }];
export const MBBS_PHASES = [{ key: 'I', name: 'Phase I' }, { key: 'II', name: 'Phase II' }, { key: 'III', name: 'Phase III Part 1' }, { key: 'IV', name: 'Phase III Part 2' }];
export const PROF_YEARS = [{ key: 'I', name: 'First Professional' }, { key: 'II', name: 'Second Professional' }, { key: 'III', name: 'Third Professional' }];
const YEAR_SETS = { pg: PG_YEARS, one: ONE_YEAR, four: FOUR_YEARS, mbbs: MBBS_PHASES, prof3: PROF_YEARS };
export const yearsOf = (p) => YEAR_SETS[p.years] || DEGREE_YEARS;

/** A starting intake per class (one division of 120, as most Pune junior colleges run) that the college edits. */
export const DEFAULT_SEATS = { junior: 120, degree: 120 };
