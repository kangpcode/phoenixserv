#!/bin/bash

#ENV#

cd "#CWD#"
nohup "#BIN#" #ARGS# > "#OUTLOG#" 2>"#ERRLOG#" &
echo "##PhoeniXServ-Process-ID$!PhoeniXServ-Process-ID##"
