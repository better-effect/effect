import { libraryConfig } from '../../tools/rslib/library.ts';
// workaround: #917
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };

export default libraryConfig(loweredUsing);
