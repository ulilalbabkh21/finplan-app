// Explicitly named mortgage/card categories cannot be used for another payment type.
export function dedicatedPaymentCategory(name,kind){
 const n=String(name||"").toLowerCase();
 return kind==="KPR"?/\bkpr\b|\bmortgage\b/.test(n):kind==="CREDIT_CARD"?/\bkartu\s+(?:kredit|credit)\b|\b(?:credit|kredit)\s+card\b|\bcc\b/.test(n):false;
}
export function paymentCategoryAllowed(name,kind){return (!dedicatedPaymentCategory(name,"KPR")||kind==="KPR")&&(!dedicatedPaymentCategory(name,"CREDIT_CARD")||kind==="CREDIT_CARD");}
