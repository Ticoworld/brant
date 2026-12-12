export type BatchState =
  | 'collecting'
  | 'awaiting-own-approval'
  | 'awaiting-others'
  | 'ready-to-submit'
  | 'expired'
  | 'settling'
  | 'confirmed'
  | 'failed';

export type BatchCancellation = 'coordinator-only' | 'closed';

export type BatchView = {
  participants: {index:number; own:boolean; approved:boolean}[];
  participantCount:number;
  ownIndex:number;
  ownLeg?: {
    side:'buy';
    quantity:string;
    averagePrice:{shannons:string; rawQuantity:string};
    feeShannons:string;
  };
  expiresAt:string;
  state:BatchState;
  settlementTxHash?:string;
  cancellation:BatchCancellation;
};
