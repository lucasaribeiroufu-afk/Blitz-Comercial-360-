import accountAccess from '../src/server/accountAccess.js';
import {sourceStatus} from '../src/server/sourceStatus.js';
export default function handler(req,res){if(req.method==='POST')return accountAccess(req,res);res.setHeader('Cache-Control','no-store');return res.status(200).json(sourceStatus());}
