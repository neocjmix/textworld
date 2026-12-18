import {release} from './release.mjs';
// The only proposed shipping profile. Values before this step are comparison arms.
export const selected=Object.freeze({...release,rowGuard:true,renewedGrace:true});
export const verificationSeeds=[46061,82517,300379,404013,751393,919619,1200643,6420917];
