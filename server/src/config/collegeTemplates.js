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
};
export const DEGREE_YEARS = [{ key: 'FY', name: 'FY' }, { key: 'SY', name: 'SY' }, { key: 'TY', name: 'TY' }];
// Two-year postgraduate courses (M.Com: FY and SY, as Pune colleges name them) and one-year diplomas
export const PG_YEARS = [{ key: 'FY', name: 'FY' }, { key: 'SY', name: 'SY' }];
export const ONE_YEAR = [{ key: '', name: '' }];
export const yearsOf = (p) => (p.years === 'pg' ? PG_YEARS : p.years === 'one' ? ONE_YEAR : DEGREE_YEARS);

/** A starting intake per class (one division of 120, as most Pune junior colleges run) that the college edits. */
export const DEFAULT_SEATS = { junior: 120, degree: 120 };
