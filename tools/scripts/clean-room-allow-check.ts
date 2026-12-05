/* eslint-disable @typescript-eslint/no-unused-vars -- RED stubs keep the final parameter signatures until implementation. */
export const REASON_PATTERN = /^generic (?:TS-API|JS) idiom; Q137 rule; #[1-9]\d*$/;
export const OWNER_REASON_PATTERN = /^[^;#]+; owner decision 2026-12-02 Q1; #661$/;
export const OWNER_Q1_LINE_DIGESTS: ReadonlySet<string> = new Set([
  '003a2bbd67c0679a555321fd6899e357ad2df5a421eda324662245c974cc90ab',
  '04101a20bf3274b6b8a753e2898b8f80d29f773f16e7ab8eb236c0250e2bd487',
  '08f2d9f13824d271ab8f43767ffc71de4603cfa3f8a49495160a0203ad90e21f',
  '09e98ec13e09583c61a6f4d2939727e80f8dbac2417f11c4c72afb7dabc475bc',
  '0bd8e3ca6c1f1d245dd946de2b4f8fb9fe1bad172214a8525bacc3dc509bcc4e',
  '190e8b73b47739f26bc80f749db99437f928d93e1fafec75bf899267d951a3c1',
  '24dcfbbe7e8be180749880c10bc485d81a2a6306142b9cf819ad1b07b9d183cd',
  '277b24bb66a872dff27954ca1e56d8e396abe240fdf82b5033f4ba24c8b87eef',
  '3584c5234231e538c3d8f638085fcc2889c0c6a82562fe76b4b51dea72825b9c',
  '37856f621150281663dd3eab4a11a6bb1ab5692be4f745e698776a2e1dd8704d',
  '3dae32e7999ddc87157b636b3236649eeb7eba5fc1e92b2d5253269573593ad1',
  '41c7d823d370665b080dfc54c4bb8c25d7f772e1ca27cf0ad27d0ddc2316e1df',
  '46d3ffa4740dcae7fc516bc4c43e9480405304c651bf5aaa3e013b590c1570db',
  '4dd89b35d4fd537f1fcd26998d36eb344fd7c83ea194b98cf47f5b4cdcae9eff',
  '583a575cc88dca9542b3a87ff361edfe9bff9c6b3499cab0c37126c327967a40',
  '61c5d1683cf45a8f3be601a2ecb74584e7f2150dcb59001f221b492d67d83cd9',
  '64c737ffc8bb3a82b2b9f24fa3b00a3d26ba6afc2fe278a7feb7855d0feb8708',
  '7b4e21bfe0719283076b4ba1c80f3e2408b9c0c8666e71b09a0e461d329ec9cb',
  '80f09964d80117c28ff70ed391c96b929ab28889c8e5e89360160019f4329c50',
  '81bb6d35c6f3bd9bb74e1d15585fa2349220c3d6e7a9bc5a078182806122ea99',
  '9a876b02efbebf3b692218d3fdd5e90178f391f26c5688c1fbac885a0f2de151',
  'ad13981c290106ba37a1ac577ecd018a994f7101dbc7920ef8e20861448be558',
  'bea5af8e00b16e645a11ba24a2b5eebf631bf3b155b1bac7f09521a5ca7623d1',
  'c6e61697468fff06369e756abb4b1486bebe999a40a3d6cdf08e6c3e8f8faa88',
  'c81c16a68229dde2da2303a91b8ac7b5f324ac5ab9c1b9cb01d012a697583676',
  'ccfa8b1ec608591860d23f61b700d655070b069dd298e72107d13360fdb4d92e',
  'cd3b42189743baa8848320a4dbf0b8e15e41aba0b1959404e70c694f51b348a4',
  'e061e308f7449b348e99b7cc4035400b966811d4663a20946ca3c400878164fa',
  'ee9f775ea4111faf12e23f8cecacc5e6c3b65f9e5cf703bda5f1e98402a071c7',
  'f68dcd6c9250a644fbc434ef3e34e6b963e687c3eae15eb46acecb68e8a0000d',
  'fc3700992bea4d3c34354c75f51b69fb2e3e3718702a8998de1cded554eb8f8e',
]);

export type AllowRule =
  | 'file'
  | 'reason'
  | 'issue-reference'
  | 'pattern'
  | 'too-short'
  | 'multi-line'
  | 'duplicate';

export interface AllowFinding {
  readonly entry: number;
  readonly rule: AllowRule;
  readonly message: string;
}

export function checkAllowEntries(
  _data: unknown,
  _ownerLines: ReadonlySet<string> = OWNER_Q1_LINE_DIGESTS,
): readonly AllowFinding[] {
  throw new Error('not implemented');
}

export function checkAllowText(
  _json: string,
  _ownerLines: ReadonlySet<string> = OWNER_Q1_LINE_DIGESTS,
): readonly AllowFinding[] {
  throw new Error('not implemented');
}

export function main(_args: readonly string[], _cwd: string): Promise<number> {
  throw new Error('not implemented');
}
