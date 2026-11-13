export type Question = {
  id: string;
  category: string;
  label: string;
  choices: string[];
  essential?: boolean;
};
const q = (
  id: string,
  category: string,
  label: string,
  choices: string,
  essential = false,
): Question => ({
  id,
  category,
  label,
  choices: choices.split("|"),
  essential,
});
export const questions = [
  q(
    "tidiness",
    "Cleanliness",
    "Shared-space tidiness",
    "Tidy daily|Weekly reset|Relaxed",
    true,
  ),
  q(
    "dishes",
    "Cleanliness",
    "Washing dishes",
    "After cooking|Same day|Next day",
  ),
  q(
    "kitchen",
    "Cleanliness",
    "Wiping down the kitchen",
    "After every use|Daily|Weekly",
  ),
  q("bathroom", "Cleanliness", "Bathroom cleaning", "Daily|Weekly|As needed"),
  q(
    "trash",
    "Cleanliness",
    "Taking the trash out",
    "Daily|On rotation|When full",
  ),
  q("chores", "Cleanliness", "Sharing chores", "Set rota|Informally|Hire help"),
  q(
    "maid",
    "Household logistics",
    "Housekeeping help",
    "Shared maid|Individual|No maid",
  ),
  q(
    "guests",
    "Guests",
    "Overnight guests",
    "No overnights|Occasional with notice|Often",
    true,
  ),
  q("friends", "Guests", "Friends dropping by", "Rarely|Occasionally|Often"),
  q(
    "notice",
    "Guests",
    "Notice for visitors",
    "A day ahead|Same day|Spontaneous",
  ),
  q("partners", "Guests", "Partner visits", "Rarely|Occasionally|Often"),
  q(
    "family",
    "Guests",
    "Family stays",
    "No stays|One or two nights|Longer stays",
  ),
  q(
    "visitorSpace",
    "Guests",
    "Visitors in shared rooms",
    "Ask first|Welcome|Keep visits private",
  ),
  q(
    "sleep",
    "Sleep & noise",
    "Sleep schedule",
    "Early nights|Regular hours|Late nights",
    true,
  ),
  q(
    "quiet",
    "Sleep & noise",
    "Quiet hours",
    "After 10 pm|After midnight|Flexible hours",
  ),
  q("remote", "Sleep & noise", "Working from home", "Rarely|Hybrid|Most days"),
  q(
    "calls",
    "Sleep & noise",
    "Calls and music",
    "Headphones|Low volume|Shared speaker",
  ),
  q(
    "food",
    "Food & kitchen",
    "Cooking at home",
    "Vegetarian only|All food welcome|Separate cookware",
    true,
  ),
  q(
    "cooking",
    "Food & kitchen",
    "Frequency of cooking",
    "Daily|Sometimes|Rarely",
  ),
  q("meals", "Food & kitchen", "Regular meals", "Self-cooked|Cook|Tiffin"),
  q(
    "groceries",
    "Food & kitchen",
    "Groceries",
    "Separate|Share basics|Share most",
  ),
  q(
    "counter",
    "Food & kitchen",
    "Kitchen use",
    "Scheduled|Coordinate as needed|Open use",
  ),
  q(
    "smoke",
    "Lifestyle",
    "Smoking indoors",
    "Smoke-free|Occasional|Allowed",
    true,
  ),
  q(
    "pets",
    "Lifestyle",
    "Pets in the flat",
    "Pet-free|Pet friendly|Have a pet",
  ),
  q(
    "alcohol",
    "Lifestyle",
    "Alcohol at home",
    "Alcohol-free|Occasional|Welcome",
  ),
  q("parties", "Lifestyle", "House gatherings", "Rarely|Occasionally|Often"),
  q(
    "social",
    "Social & privacy",
    "Household vibe",
    "Mostly private|Mix of both|Social home",
    true,
  ),
  q(
    "borrow",
    "Social & privacy",
    "Borrowing personal items",
    "Ask every time|Share some items|Keep separate",
  ),
  q(
    "sharedSpace",
    "Social & privacy",
    "Shared-space use",
    "Coordinate first|Open use|Quiet use",
  ),
  q(
    "feedback",
    "Social & privacy",
    "Talking through issues",
    "Face to face|Message first|House check-in",
  ),
  q(
    "bills",
    "Finances",
    "Utilities, internet and gas",
    "Equal split|By usage|Included in rent",
    true,
  ),
  q(
    "supplies",
    "Finances",
    "Shared supplies",
    "Split essentials|Individual|Take turns",
  ),
  q(
    "services",
    "Finances",
    "Cook and maid expenses",
    "Equal split|Opt-in split|Individual",
  ),
  q(
    "purchases",
    "Finances",
    "Shared purchases",
    "Agree first|Small purchases okay|Separate",
  ),
  q(
    "due",
    "Finances",
    "Bill payment timing",
    "Before due date|On due date|Flexible",
  ),
];
export const essentials = questions.filter((item) => item.essential);
export const categories = [...new Set(questions.map((item) => item.category))];
