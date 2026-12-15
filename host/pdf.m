#import <Foundation/Foundation.h>
#import <PDFKit/PDFKit.h>
int main(void){ @autoreleasepool {
 NSData *data = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
 PDFDocument *pdf=[[PDFDocument alloc] initWithData:data];
 if (!pdf || [pdf isLocked]) return 1;
 for(NSUInteger i=0;i<MIN(pdf.pageCount,200);i++) { @autoreleasepool {
   NSString *s=[pdf pageAtIndex:i].string;
   if(s) printf("%s\f",[[s substringToIndex:MIN(s.length,5000)] UTF8String]);
   else printf("\f");
 }}
}return 0;}
